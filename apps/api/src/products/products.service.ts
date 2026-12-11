import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { parseCsv } from '../common/csv';
import { dateOnly, todayInTz } from '../common/dates';
import { page, paginate } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { ProductDto, ProductQuery, UpdateProductDto } from './products.dto';

export const CSV_COLUMNS = ['sku', 'barcode', 'nameAr', 'nameEn', 'category', 'manufacturer', 'dosageForm', 'strength', 'packSize', 'unit', 'purchasePrice', 'sellingPrice', 'minStockLevel', 'description', 'isActive'];

@Injectable()
export class ProductsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** Sellable stock = active, non-expired batches. Expired stock is reported separately. */
  async stockFor(pharmacyId: string, productIds: string[]) {
    if (!productIds.length) return new Map<string, { sellable: number; expired: number }>();
    const ph = await this.prisma.pharmacy.findUniqueOrThrow({ where: { id: pharmacyId }, select: { timezone: true } });
    const today = dateOnly(todayInTz(ph.timezone));
    const [sellable, expired] = await Promise.all([
      this.prisma.inventoryBatch.groupBy({ by: ['productId'], where: { pharmacyId, productId: { in: productIds }, isActive: true, expiryDate: { gt: today } }, _sum: { quantity: true } }),
      this.prisma.inventoryBatch.groupBy({ by: ['productId'], where: { pharmacyId, productId: { in: productIds }, OR: [{ expiryDate: { lte: today } }, { isActive: false }] }, _sum: { quantity: true } }),
    ]);
    const map = new Map(productIds.map((id) => [id, { sellable: 0, expired: 0 }]));
    sellable.forEach((r) => (map.get(r.productId)!.sellable = r._sum.quantity ?? 0));
    expired.forEach((r) => (map.get(r.productId)!.expired = r._sum.quantity ?? 0));
    return map;
  }

  async list(u: AuthUser, q: ProductQuery) {
    const where: Prisma.ProductWhereInput = { pharmacyId: u.pharmacyId };
    if (q.status === 'active') Object.assign(where, { isActive: true, archivedAt: null });
    if (q.status === 'inactive') Object.assign(where, { isActive: false, archivedAt: null });
    if (q.status === 'archived') where.archivedAt = { not: null };
    if (q.categoryId) where.categoryId = q.categoryId;
    if (q.barcode) where.barcode = q.barcode;
    if (q.search) {
      const s = q.search.trim();
      where.OR = [
        { nameAr: { contains: s, mode: 'insensitive' } },
        { nameEn: { contains: s, mode: 'insensitive' } },
        { sku: { contains: s, mode: 'insensitive' } },
        { barcode: s },
      ];
    }
    if (q.lowStock) {
      // Low-stock filtering needs the computed stock, so resolve ids first.
      const ids = await this.lowStockIds(u.pharmacyId);
      where.id = { in: ids };
    }
    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({ where, include: { category: true }, orderBy: { nameAr: 'asc' }, ...paginate(q) }),
      this.prisma.product.count({ where }),
    ]);
    const stock = await this.stockFor(u.pharmacyId, rows.map((r) => r.id));
    return page(rows.map((r) => ({ ...r, stock: stock.get(r.id)!.sellable, expiredStock: stock.get(r.id)!.expired })), total, q);
  }

  async lowStockIds(pharmacyId: string) {
    const products = await this.prisma.product.findMany({ where: { pharmacyId, isActive: true, archivedAt: null }, select: { id: true, minStockLevel: true } });
    const stock = await this.stockFor(pharmacyId, products.map((p) => p.id));
    return products.filter((p) => stock.get(p.id)!.sellable <= p.minStockLevel).map((p) => p.id);
  }

  async get(u: AuthUser, id: string) {
    const p = await this.prisma.product.findFirst({
      where: { id, pharmacyId: u.pharmacyId },
      include: { category: true, batches: { orderBy: { expiryDate: 'asc' }, include: { supplier: { select: { id: true, name: true } } } } },
    });
    if (!p) throw new NotFoundException('Product not found');
    const stock = (await this.stockFor(u.pharmacyId, [id])).get(id)!;
    return { ...p, stock: stock.sellable, expiredStock: stock.expired };
  }

  private async assertCategory(u: AuthUser, categoryId?: string | null) {
    if (categoryId && !(await this.prisma.category.findFirst({ where: { id: categoryId, pharmacyId: u.pharmacyId } }))) {
      throw new BadRequestException('Category not found');
    }
  }

  async create(u: AuthUser, dto: ProductDto) {
    await this.assertCategory(u, dto.categoryId);
    const p = await this.prisma.product.create({ data: { ...dto, barcode: dto.barcode || null, pharmacyId: u.pharmacyId } });
    await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'product.created', entityType: 'Product', entityId: p.id });
    return p;
  }

  async update(u: AuthUser, id: string, dto: UpdateProductDto) {
    await this.get(u, id);
    await this.assertCategory(u, dto.categoryId);
    const p = await this.prisma.product.update({ where: { id }, data: { ...dto, ...(dto.barcode !== undefined && { barcode: dto.barcode || null }) } });
    await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'product.updated', entityType: 'Product', entityId: id, metadata: { fields: Object.keys(dto) } });
    return p;
  }

  /** Archive instead of delete: sales and stock history keep their references. */
  async setArchived(u: AuthUser, id: string, archived: boolean) {
    await this.get(u, id);
    const p = await this.prisma.product.update({ where: { id }, data: { archivedAt: archived ? new Date() : null, isActive: !archived } });
    await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: archived ? 'product.archived' : 'product.restored', entityType: 'Product', entityId: id });
    return p;
  }

  async exportRows(u: AuthUser) {
    const rows = await this.prisma.product.findMany({ where: { pharmacyId: u.pharmacyId, archivedAt: null }, include: { category: true }, orderBy: { nameAr: 'asc' } });
    return rows.map((r) => ({ ...r, category: r.category?.nameAr ?? '', purchasePrice: r.purchasePrice.toFixed(2), sellingPrice: r.sellingPrice.toFixed(2) }));
  }

  /**
   * Imports products from CSV. Rows are upserted by SKU. Every row is validated first;
   * nothing is written if any row is invalid, so a partial import can't happen.
   */
  async importCsv(u: AuthUser, text: string) {
    const rows = parseCsv(text);
    if (!rows.length) throw new BadRequestException('CSV is empty');
    if (rows.length > 5000) throw new BadRequestException('CSV is limited to 5000 rows');
    const errors: { row: number; message: string }[] = [];
    const money = (v: string) => /^\d+(\.\d{1,2})?$/.test(v);
    const seen = new Set<string>();
    rows.forEach((r, i) => {
      const n = i + 2;
      if (!r.sku) errors.push({ row: n, message: 'sku is required' });
      else if (seen.has(r.sku)) errors.push({ row: n, message: `duplicate sku ${r.sku}` });
      seen.add(r.sku);
      if (!r.nameAr) errors.push({ row: n, message: 'nameAr is required' });
      if (!money(r.purchasePrice ?? '')) errors.push({ row: n, message: 'purchasePrice must be a number with up to 2 decimals' });
      if (!money(r.sellingPrice ?? '')) errors.push({ row: n, message: 'sellingPrice must be a number with up to 2 decimals' });
      if (r.minStockLevel && !/^\d+$/.test(r.minStockLevel)) errors.push({ row: n, message: 'minStockLevel must be a whole number' });
    });
    if (errors.length) throw new BadRequestException({ message: 'CSV validation failed', errors: errors.slice(0, 50) });

    const result = await this.prisma.$transaction(async (tx) => {
      const cats = new Map((await tx.category.findMany({ where: { pharmacyId: u.pharmacyId } })).map((c) => [c.nameAr, c.id]));
      let created = 0, updated = 0;
      for (const r of rows) {
        let categoryId: string | null = null;
        if (r.category) {
          categoryId = cats.get(r.category) ?? null;
          if (!categoryId) {
            categoryId = (await tx.category.create({ data: { pharmacyId: u.pharmacyId, nameAr: r.category } })).id;
            cats.set(r.category, categoryId);
          }
        }
        const data = {
          nameAr: r.nameAr, nameEn: r.nameEn || null, barcode: r.barcode || null, categoryId,
          manufacturer: r.manufacturer || null, dosageForm: r.dosageForm || null, strength: r.strength || null,
          packSize: r.packSize || null, unit: r.unit || 'box', purchasePrice: r.purchasePrice, sellingPrice: r.sellingPrice,
          minStockLevel: Number(r.minStockLevel || 0), description: r.description || null,
          isActive: r.isActive ? r.isActive.toLowerCase() !== 'false' : true,
        };
        const existing = await tx.product.findUnique({ where: { pharmacyId_sku: { pharmacyId: u.pharmacyId, sku: r.sku } } });
        if (existing) { await tx.product.update({ where: { id: existing.id }, data }); updated++; }
        else { await tx.product.create({ data: { ...data, sku: r.sku, pharmacyId: u.pharmacyId } }); created++; }
      }
      return { created, updated };
    }, { timeout: 60_000 });
    await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'product.imported', entityType: 'Product', metadata: result });
    return result;
  }
}
