import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { addDays, dateOnly, dayRange, sqlTs, startOfDayInTz, todayInTz } from '../common/dates';
import { round2, ZERO } from '../common/money';
import { PrismaService } from '../prisma/prisma.service';
import { ProductsService } from '../products/products.service';

export interface Range { from: string; to: string }
const dec = (v: Prisma.Decimal | null | undefined) => v ?? ZERO;

/**
 * Financial formulas (documented in docs/BUSINESS_RULES.md):
 *   grossSales   = Σ sale.subtotal
 *   discounts    = Σ sale.discount
 *   refunds      = Σ return.refundAmount          (by return date)
 *   netRevenue   = grossSales − discounts − refunds
 *   cogs         = Σ sale.totalCost − Σ restocked return lines (qty × unitCost)
 *   grossProfit  = netRevenue − cogs
 *   expenses     = Σ expense.amount
 *   netProfit    = grossProfit − expenses        (estimate; excludes stock write-offs, shown separately)
 */
@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService, private products: ProductsService) {}

  async tz(pharmacyId: string) {
    return (await this.prisma.pharmacy.findUniqueOrThrow({ where: { id: pharmacyId }, select: { timezone: true } })).timezone;
  }

  async defaultRange(pharmacyId: string, r: Partial<Range>, days = 30): Promise<Range & { tz: string }> {
    const tz = await this.tz(pharmacyId);
    const to = r.to ?? todayInTz(tz);
    return { from: r.from ?? addDays(to, -(days - 1)), to, tz };
  }

  async financialSummary(pharmacyId: string, range: Partial<Range>) {
    const { from, to, tz } = await this.defaultRange(pharmacyId, range);
    const createdAt = dayRange(from, to, tz);
    const [sales, returns, restockedCost, expenses, losses] = await Promise.all([
      this.prisma.sale.aggregate({ where: { pharmacyId, createdAt }, _sum: { subtotal: true, discount: true, total: true, totalCost: true }, _count: true }),
      this.prisma.saleReturn.aggregate({ where: { pharmacyId, createdAt }, _sum: { refundAmount: true }, _count: true }),
      this.prisma.$queryRaw<{ v: Prisma.Decimal | null }[]>`
        SELECT SUM(ri."quantity" * ri."unitCost") AS v FROM "SaleReturnItem" ri JOIN "SaleReturn" r ON r."id" = ri."returnId"
        WHERE r."pharmacyId" = ${pharmacyId} AND ri."disposition" = 'RESTOCKED' AND r."createdAt" >= ${sqlTs(createdAt.gte)}::timestamp AND r."createdAt" < ${sqlTs(createdAt.lt)}::timestamp`,
      this.prisma.expense.aggregate({ where: { pharmacyId, date: { gte: dateOnly(from), lte: dateOnly(to) } }, _sum: { amount: true } }),
      this.prisma.$queryRaw<{ v: Prisma.Decimal | null }[]>`
        SELECT SUM(-m."quantity" * m."unitCost") AS v FROM "StockMovement" m
        WHERE m."pharmacyId" = ${pharmacyId} AND m."quantity" < 0 AND m."type" IN ('WRITE_OFF', 'ADJUSTMENT') AND m."createdAt" >= ${sqlTs(createdAt.gte)}::timestamp AND m."createdAt" < ${sqlTs(createdAt.lt)}::timestamp`,
    ]);
    const grossSales = dec(sales._sum.subtotal);
    const discounts = dec(sales._sum.discount);
    const refunds = dec(returns._sum.refundAmount);
    const netRevenue = grossSales.minus(discounts).minus(refunds);
    const cogs = dec(sales._sum.totalCost).minus(dec(restockedCost[0]?.v));
    const grossProfit = netRevenue.minus(cogs);
    const exp = dec(expenses._sum.amount);
    const f = (d: Prisma.Decimal) => round2(d).toFixed(2);
    return {
      from, to,
      salesCount: sales._count, returnsCount: returns._count,
      grossSales: f(grossSales), discounts: f(discounts), refunds: f(refunds), netRevenue: f(netRevenue),
      cogs: f(cogs), grossProfit: f(grossProfit),
      grossMarginPercent: netRevenue.gt(0) ? round2(grossProfit.div(netRevenue).mul(100)).toFixed(2) : '0.00',
      expenses: f(exp), netProfitEstimate: f(grossProfit.minus(exp)),
      stockLosses: f(dec(losses[0]?.v)),
      averageSale: sales._count ? f(dec(sales._sum.total).div(sales._count)) : '0.00',
    };
  }

  async salesSeries(pharmacyId: string, range: Partial<Range>, groupBy: 'day' | 'week' | 'month' = 'day') {
    const { from, to, tz } = await this.defaultRange(pharmacyId, range);
    const r = dayRange(from, to, tz);
    const rows = await this.prisma.$queryRaw<{ bucket: Date; count: bigint; revenue: Prisma.Decimal; cost: Prisma.Decimal; discount: Prisma.Decimal }[]>`
      SELECT date_trunc(${groupBy}, ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}) AS bucket,
             COUNT(*) AS count, SUM("total") AS revenue, SUM("totalCost") AS cost, SUM("discount") AS discount
      FROM "Sale" WHERE "pharmacyId" = ${pharmacyId} AND "createdAt" >= ${sqlTs(r.gte)}::timestamp AND "createdAt" < ${sqlTs(r.lt)}::timestamp
      GROUP BY 1 ORDER BY 1`;
    const byKey = new Map(rows.map((x) => [x.bucket.toISOString().slice(0, 10), x]));
    // Fill empty days so charts show gaps as zero rather than skipping them.
    const keys: string[] = [];
    if (groupBy === 'day') for (let d = from; d <= to; d = addDays(d, 1)) keys.push(d);
    else keys.push(...byKey.keys());
    return keys.map((k) => {
      const x = byKey.get(k);
      const revenue = dec(x?.revenue), cost = dec(x?.cost);
      return { period: k, salesCount: Number(x?.count ?? 0), revenue: revenue.toFixed(2), cost: cost.toFixed(2), grossProfit: revenue.minus(cost).toFixed(2), discount: dec(x?.discount).toFixed(2) };
    });
  }

  /** Line-level performance (before invoice-level discounts). Quantities are net of returns. */
  async productPerformance(pharmacyId: string, range: Partial<Range>, limit = 50, order: 'quantity' | 'revenue' = 'quantity') {
    const { from, to, tz } = await this.defaultRange(pharmacyId, range);
    const r = dayRange(from, to, tz);
    const rows = await this.prisma.$queryRaw<{ productId: string; nameAr: string; nameEn: string | null; sold: bigint; returned: bigint; revenue: Prisma.Decimal; cost: Prisma.Decimal }[]>`
      SELECT si."productId", MAX(si."productNameAr") AS "nameAr", MAX(si."productNameEn") AS "nameEn",
             SUM(si."quantity") AS sold, SUM(si."returnedQuantity") AS returned,
             SUM(si."unitPrice" * (si."quantity" - si."returnedQuantity")) AS revenue,
             SUM(si."unitCost" * (si."quantity" - si."returnedQuantity")) AS cost
      FROM "SaleItem" si JOIN "Sale" s ON s."id" = si."saleId"
      WHERE s."pharmacyId" = ${pharmacyId} AND s."createdAt" >= ${sqlTs(r.gte)}::timestamp AND s."createdAt" < ${sqlTs(r.lt)}::timestamp
      GROUP BY si."productId"
      ORDER BY ${order === 'revenue' ? Prisma.sql`revenue` : Prisma.sql`SUM(si."quantity" - si."returnedQuantity")`} DESC
      LIMIT ${limit}`;
    return { from, to, items: rows.map((x) => ({
      productId: x.productId, nameAr: x.nameAr, nameEn: x.nameEn, quantitySold: Number(x.sold), quantityReturned: Number(x.returned),
      netQuantity: Number(x.sold) - Number(x.returned), revenue: dec(x.revenue).toFixed(2), cost: dec(x.cost).toFixed(2), grossProfit: dec(x.revenue).minus(dec(x.cost)).toFixed(2),
    })) };
  }

  /** Compares the last `days` with the `days` before that; products whose net quantity dropped. */
  async decliningProducts(pharmacyId: string, days = 30, limit = 20) {
    const tz = await this.tz(pharmacyId);
    const today = todayInTz(tz);
    const curFrom = addDays(today, -(days - 1)), prevTo = addDays(curFrom, -1), prevFrom = addDays(prevTo, -(days - 1));
    const [cur, prev] = await Promise.all([
      this.productPerformance(pharmacyId, { from: curFrom, to: today }, 1000),
      this.productPerformance(pharmacyId, { from: prevFrom, to: prevTo }, 1000),
    ]);
    const curMap = new Map(cur.items.map((i) => [i.productId, i.netQuantity]));
    return {
      currentPeriod: { from: curFrom, to: today }, previousPeriod: { from: prevFrom, to: prevTo },
      items: prev.items
        .map((p) => ({ productId: p.productId, nameAr: p.nameAr, nameEn: p.nameEn, previousQuantity: p.netQuantity, currentQuantity: curMap.get(p.productId) ?? 0 }))
        .filter((x) => x.currentQuantity < x.previousQuantity)
        .map((x) => ({ ...x, changePercent: x.previousQuantity ? Math.round(((x.currentQuantity - x.previousQuantity) / x.previousQuantity) * 100) : 0 }))
        .sort((a, b) => a.changePercent - b.changePercent)
        .slice(0, limit),
    };
  }

  async lowStock(pharmacyId: string) {
    const ids = await this.products.lowStockIds(pharmacyId);
    const rows = await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, nameAr: true, nameEn: true, sku: true, minStockLevel: true }, orderBy: { nameAr: 'asc' } });
    const stock = await this.products.stockFor(pharmacyId, ids);
    return rows.map((r) => ({ ...r, stock: stock.get(r.id)!.sellable, shortage: r.minStockLevel - stock.get(r.id)!.sellable }));
  }

  /** Restock suggestions: low-stock items with their average daily sales over the last 30 days. */
  async restockSuggestions(pharmacyId: string) {
    const low = await this.lowStock(pharmacyId);
    const perf = await this.productPerformance(pharmacyId, {}, 1000);
    const sold = new Map(perf.items.map((p) => [p.productId, p.netQuantity]));
    return low.map((l) => {
      const avgDaily = (sold.get(l.id) ?? 0) / 30;
      return { ...l, soldLast30Days: sold.get(l.id) ?? 0, avgDailySales: Math.round(avgDaily * 100) / 100, daysOfStockLeft: avgDaily > 0 ? Math.floor(l.stock / avgDaily) : null };
    }).sort((a, b) => b.soldLast30Days - a.soldLast30Days);
  }

  async expiring(pharmacyId: string, days = 90) {
    const tz = await this.tz(pharmacyId);
    const today = todayInTz(tz);
    const rows = await this.prisma.inventoryBatch.findMany({
      where: { pharmacyId, quantity: { gt: 0 }, expiryDate: { lte: dateOnly(addDays(today, days)) } },
      include: { product: { select: { nameAr: true, nameEn: true, sku: true } } }, orderBy: { expiryDate: 'asc' }, take: 500,
    });
    const t = dateOnly(today).getTime();
    return rows.map((b) => ({
      batchId: b.id, productId: b.productId, nameAr: b.product.nameAr, nameEn: b.product.nameEn, sku: b.product.sku, batchNumber: b.batchNumber,
      expiryDate: b.expiryDate.toISOString().slice(0, 10), daysToExpiry: Math.round((b.expiryDate.getTime() - t) / 86400_000),
      quantity: b.quantity, value: b.unitCost.mul(b.quantity).toFixed(2),
    })).map((b) => ({ ...b, status: b.daysToExpiry <= 0 ? 'EXPIRED' : 'EXPIRING' }));
  }

  async purchases(pharmacyId: string, range: Partial<Range>) {
    const { from, to, tz } = await this.defaultRange(pharmacyId, range);
    const rows = await this.prisma.purchase.findMany({
      where: { pharmacyId, status: 'CONFIRMED', purchaseDate: dayRange(from, to, tz) },
      include: { supplier: { select: { name: true } }, _count: { select: { items: true } } }, orderBy: { purchaseDate: 'desc' },
    });
    const bySupplier = new Map<string, { supplier: string; count: number; total: Prisma.Decimal; paid: Prisma.Decimal }>();
    rows.forEach((p) => {
      const e = bySupplier.get(p.supplierId) ?? { supplier: p.supplier.name, count: 0, total: ZERO, paid: ZERO };
      bySupplier.set(p.supplierId, { ...e, count: e.count + 1, total: e.total.plus(p.total), paid: e.paid.plus(p.paidAmount) });
    });
    return {
      from, to,
      items: rows.map((p) => ({ id: p.id, number: p.number, supplier: p.supplier.name, invoiceRef: p.invoiceRef, purchaseDate: p.purchaseDate, items: p._count.items, total: p.total.toFixed(2), paidAmount: p.paidAmount.toFixed(2) })),
      bySupplier: [...bySupplier.values()].map((s) => ({ supplier: s.supplier, count: s.count, total: s.total.toFixed(2), paid: s.paid.toFixed(2) })),
      total: rows.reduce((a, p) => a.plus(p.total), ZERO).toFixed(2),
    };
  }

  async returns(pharmacyId: string, range: Partial<Range>) {
    const { from, to, tz } = await this.defaultRange(pharmacyId, range);
    const rows = await this.prisma.saleReturn.findMany({
      where: { pharmacyId, createdAt: dayRange(from, to, tz) },
      include: { sale: { select: { number: true } }, items: { include: { saleItem: { select: { productNameAr: true } } } } }, orderBy: { createdAt: 'desc' },
    });
    return {
      from, to,
      items: rows.flatMap((r) => r.items.map((i) => ({ returnNumber: r.number, saleNumber: r.sale.number, date: r.createdAt, product: i.saleItem.productNameAr, quantity: i.quantity, refund: i.refundAmount.toFixed(2), disposition: i.disposition, reason: r.reason }))),
      totalRefunds: rows.reduce((a, r) => a.plus(r.refundAmount), ZERO).toFixed(2),
      count: rows.length,
    };
  }

  async dashboard(pharmacyId: string) {
    const tz = await this.tz(pharmacyId);
    const today = todayInTz(tz);
    const t = dateOnly(today);
    const [summary, totalProducts, lowStock, nearExpiry, expired, recentSales, top, chart] = await Promise.all([
      this.financialSummary(pharmacyId, { from: today, to: today }),
      this.prisma.product.count({ where: { pharmacyId, archivedAt: null } }),
      this.products.lowStockIds(pharmacyId),
      this.prisma.inventoryBatch.count({ where: { pharmacyId, quantity: { gt: 0 }, expiryDate: { gt: t, lte: dateOnly(addDays(today, 30)) } } }),
      this.prisma.inventoryBatch.count({ where: { pharmacyId, quantity: { gt: 0 }, expiryDate: { lte: t } } }),
      this.prisma.sale.findMany({ where: { pharmacyId }, orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, number: true, total: true, createdAt: true, cashier: { select: { name: true } }, payments: { select: { method: true } } } }),
      this.productPerformance(pharmacyId, { from: addDays(today, -29), to: today }, 5),
      this.salesSeries(pharmacyId, { from: addDays(today, -13), to: today }, 'day'),
    ]);
    return {
      today, startOfToday: startOfDayInTz(today, tz),
      todaySales: summary.netRevenue, todaySalesCount: summary.salesCount, todayGrossProfit: summary.grossProfit,
      totalProducts, lowStockCount: lowStock.length, nearExpiryBatches: nearExpiry, expiredBatches: expired,
      recentSales, topProducts: top.items, salesChart: chart,
    };
  }
}
