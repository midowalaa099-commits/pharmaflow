import type { Permission } from '@pharmaflow/shared';
import { z } from 'zod';
import { AuthUser } from '../common/auth-user';
import { dateOnly, todayInTz } from '../common/dates';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';

export interface ToolCtx { user: AuthUser; prisma: PrismaService; reports: ReportsService }

export interface AiTool<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  permissions: Permission[];
  input: S;
  run(ctx: ToolCtx, input: z.infer<S>): Promise<unknown>;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const range = z.object({ from: isoDate.optional(), to: isoDate.optional() }).strict();
const tool = <S extends z.ZodType>(t: AiTool<S>) => t as unknown as AiTool;

/**
 * Read-only business tools. Each one is scoped to the caller's pharmacy and gated by the
 * caller's permissions. None of them can change data.
 */
export const AI_TOOLS: AiTool[] = [
  tool({
    name: 'get_expiring_batches',
    description: 'Inventory batches that are already expired or expire within N days, with quantities and cost value.',
    permissions: ['inventory.view'],
    input: z.object({ days: z.number().int().min(1).max(365).default(90) }).strict(),
    run: (c, i) => c.reports.expiring(c.user.pharmacyId, i.days),
  }),
  tool({
    name: 'get_low_stock_products',
    description: 'Active products whose sellable (non-expired) stock is at or below their minimum stock level.',
    permissions: ['inventory.view'],
    input: z.object({}).strict(),
    run: (c) => c.reports.lowStock(c.user.pharmacyId),
  }),
  tool({
    name: 'get_top_selling_products',
    description: 'Best-selling products by net quantity in a date range (defaults to the last 30 days).',
    permissions: ['reports.view'],
    input: range.extend({ limit: z.number().int().min(1).max(50).default(10) }).strict(),
    run: async (c, i) => {
      const r = await c.reports.productPerformance(c.user.pharmacyId, i, i.limit);
      return c.user.permissions.includes('reports.financial') ? r : { ...r, items: r.items.map(({ cost, grossProfit, ...x }) => x) };
    },
  }),
  tool({
    name: 'get_sales_summary',
    description: 'Financial summary for a date range: gross sales, discounts, refunds, net revenue, COGS, gross profit, expenses.',
    permissions: ['reports.financial'],
    input: range,
    run: (c, i) => c.reports.financialSummary(c.user.pharmacyId, i),
  }),
  tool({
    name: 'get_sales_trend',
    description: 'Sales count and revenue per day, week or month in a date range.',
    permissions: ['reports.view'],
    input: range.extend({ groupBy: z.enum(['day', 'week', 'month']).default('day') }).strict(),
    run: (c, i) => c.reports.salesSeries(c.user.pharmacyId, i, i.groupBy),
  }),
  tool({
    name: 'get_declining_products',
    description: 'Products whose sales quantity in the last N days dropped compared with the N days before.',
    permissions: ['reports.view'],
    input: z.object({ days: z.number().int().min(7).max(90).default(30) }).strict(),
    run: (c, i) => c.reports.decliningProducts(c.user.pharmacyId, i.days),
  }),
  tool({
    name: 'get_restock_suggestions',
    description: 'Low-stock products with their sales over the last 30 days and estimated days of stock left. Data only; the owner decides what to order.',
    permissions: ['inventory.view', 'reports.view'],
    input: z.object({}).strict(),
    run: (c) => c.reports.restockSuggestions(c.user.pharmacyId),
  }),
  tool({
    name: 'search_products',
    description: 'Look up products by name, SKU or barcode. Returns current selling price and sellable stock from the database.',
    permissions: ['products.view'],
    input: z.object({ query: z.string().min(1).max(100) }).strict(),
    run: async (c, i) => {
      const ph = await c.prisma.pharmacy.findUniqueOrThrow({ where: { id: c.user.pharmacyId } });
      const today = dateOnly(todayInTz(ph.timezone));
      const rows = await c.prisma.product.findMany({
        where: { pharmacyId: c.user.pharmacyId, archivedAt: null, OR: [{ nameAr: { contains: i.query, mode: 'insensitive' } }, { nameEn: { contains: i.query, mode: 'insensitive' } }, { sku: i.query }, { barcode: i.query }] },
        include: { batches: { where: { isActive: true, quantity: { gt: 0 }, expiryDate: { gt: today } }, select: { quantity: true, expiryDate: true } } },
        take: 10,
      });
      return rows.map((p) => ({
        id: p.id, nameAr: p.nameAr, nameEn: p.nameEn, sku: p.sku, isActive: p.isActive, sellingPrice: p.sellingPrice.toFixed(2), currency: ph.currency,
        sellableStock: p.batches.reduce((s, b) => s + b.quantity, 0),
        nextExpiry: p.batches.map((b) => b.expiryDate).sort((a, b) => +a - +b)[0]?.toISOString().slice(0, 10) ?? null,
      }));
    },
  }),
];

export const findTool = (name: string) => AI_TOOLS.find((t) => t.name === name);
export const allowedTools = (u: AuthUser) => AI_TOOLS.filter((t) => t.permissions.every((p) => u.permissions.includes(p)));
