import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Prisma, StockMovementType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength, NotEquals } from 'class-validator';
import type { Response } from 'express';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { sendCsv } from '../common/csv';
import { addDays, dateOnly, dayRange, todayInTz } from '../common/dates';
import { page, paginate, PageQuery } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { ProductsModule, } from '../products/products.module';
import { ProductsService } from '../products/products.service';
import { StockService } from './stock.service';

class BatchQuery extends PageQuery {
  @ApiPropertyOptional() @IsOptional() @IsUUID() productId?: string;
  @ApiPropertyOptional({ enum: ['sellable', 'expired', 'expiring', 'inactive', 'empty', 'all'] })
  @IsOptional() @IsIn(['sellable', 'expired', 'expiring', 'inactive', 'empty', 'all']) status = 'all';
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) days = 90;
  @ApiPropertyOptional({ enum: ['expiryDate', 'quantity', 'receivedAt'] }) @IsOptional() @IsIn(['expiryDate', 'quantity', 'receivedAt']) sort = 'expiryDate';
  @ApiPropertyOptional() @IsOptional() @IsIn(['csv']) format?: string;
}
class MovementQuery extends PageQuery {
  @ApiPropertyOptional() @IsOptional() @IsUUID() productId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() batchId?: string;
  @ApiPropertyOptional({ enum: StockMovementType }) @IsOptional() @IsEnum(StockMovementType) type?: StockMovementType;
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
}
class AdjustmentDto {
  @ApiProperty() @IsUUID() batchId: string;
  @ApiProperty({ description: 'Signed change, e.g. -2 for breakage, +1 for a count correction' }) @IsInt() @NotEquals(0) quantityChange: number;
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(300) reason: string;
}
class WriteOffDto {
  @ApiPropertyOptional({ description: 'Defaults to the full remaining quantity' }) @IsOptional() @IsInt() @Min(1) quantity?: number;
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(300) reason: string;
}
class BatchStatusDto {
  @ApiProperty() @IsBoolean() isActive: boolean;
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(300) reason: string;
}

@Injectable()
export class InventoryService {
  constructor(private prisma: PrismaService, private stock: StockService, private audit: AuditService, private products: ProductsService) {}

  async today(pharmacyId: string) {
    const ph = await this.prisma.pharmacy.findUniqueOrThrow({ where: { id: pharmacyId }, select: { timezone: true } });
    return todayInTz(ph.timezone);
  }

  async batches(u: AuthUser, q: BatchQuery) {
    const today = await this.today(u.pharmacyId);
    const t = dateOnly(today);
    const where: Prisma.InventoryBatchWhereInput = { pharmacyId: u.pharmacyId };
    if (q.productId) where.productId = q.productId;
    if (q.search) where.OR = [{ batchNumber: { contains: q.search, mode: 'insensitive' } }, { product: { nameAr: { contains: q.search, mode: 'insensitive' } } }, { product: { nameEn: { contains: q.search, mode: 'insensitive' } } }];
    if (q.status === 'sellable') Object.assign(where, { isActive: true, quantity: { gt: 0 }, expiryDate: { gt: t } });
    if (q.status === 'expired') Object.assign(where, { quantity: { gt: 0 }, expiryDate: { lte: t } });
    if (q.status === 'expiring') Object.assign(where, { quantity: { gt: 0 }, expiryDate: { gt: t, lte: dateOnly(addDays(today, q.days)) } });
    if (q.status === 'inactive') Object.assign(where, { isActive: false, quantity: { gt: 0 } });
    if (q.status === 'empty') where.quantity = 0;
    const orderBy = { [q.sort]: q.sort === 'expiryDate' ? 'asc' : 'desc' } as Prisma.InventoryBatchOrderByWithRelationInput;
    const include = { product: { select: { id: true, nameAr: true, nameEn: true, sku: true } }, supplier: { select: { id: true, name: true } }, purchaseItem: { select: { purchase: { select: { id: true, number: true } } } } };
    const [rows, total] = await Promise.all([
      this.prisma.inventoryBatch.findMany({ where, include, orderBy, ...(q.format === 'csv' ? { skip: 0, take: 10000 } : paginate(q)) }),
      this.prisma.inventoryBatch.count({ where }),
    ]);
    const items = rows.map((b) => {
      const daysToExpiry = Math.round((b.expiryDate.getTime() - t.getTime()) / 86400_000);
      return { ...b, daysToExpiry, isExpired: daysToExpiry <= 0, value: b.unitCost.mul(b.quantity).toFixed(2) };
    });
    return page(items, total, q);
  }

  async batchCsv(u: AuthUser, q: BatchQuery, res: Response) {
    const { items } = await this.batches(u, q);
    return sendCsv(res, `batches-${q.status}.csv`, items.map((b) => ({
      product: b.product.nameAr, sku: b.product.sku, batchNumber: b.batchNumber, expiryDate: b.expiryDate.toISOString().slice(0, 10),
      daysToExpiry: b.daysToExpiry, quantity: b.quantity, unitCost: b.unitCost.toFixed(2), value: b.value, supplier: b.supplier?.name ?? '', active: b.isActive,
    })));
  }

  async movements(u: AuthUser, q: MovementQuery) {
    const tz = (await this.prisma.pharmacy.findUniqueOrThrow({ where: { id: u.pharmacyId } })).timezone;
    const where: Prisma.StockMovementWhereInput = { pharmacyId: u.pharmacyId, productId: q.productId, batchId: q.batchId, type: q.type };
    if (q.from || q.to) where.createdAt = dayRange(q.from ?? '2000-01-01', q.to ?? todayInTz(tz), tz);
    if (q.search) where.product = { OR: [{ nameAr: { contains: q.search, mode: 'insensitive' } }, { nameEn: { contains: q.search, mode: 'insensitive' } }] };
    const [rows, total] = await Promise.all([
      this.prisma.stockMovement.findMany({ where, orderBy: { createdAt: 'desc' }, include: { product: { select: { id: true, nameAr: true, nameEn: true } }, batch: { select: { id: true, batchNumber: true, expiryDate: true } } }, ...paginate(q) }),
      this.prisma.stockMovement.count({ where }),
    ]);
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, name: true } });
    const names = new Map(users.map((x) => [x.id, x.name]));
    return page(rows.map((r) => ({ ...r, userName: names.get(r.userId) ?? '' })), total, q);
  }

  async overview(u: AuthUser) {
    const t = await this.today(u.pharmacyId);
    const [val] = await this.prisma.$queryRaw<{ sellable: Prisma.Decimal | null; expired: Prisma.Decimal | null; units: bigint | null; expiredUnits: bigint | null }[]>`
      SELECT
        SUM(CASE WHEN "isActive" AND "expiryDate" > ${t}::date THEN "quantity" * "unitCost" END) AS sellable,
        SUM(CASE WHEN NOT "isActive" OR "expiryDate" <= ${t}::date THEN "quantity" * "unitCost" END) AS expired,
        SUM(CASE WHEN "isActive" AND "expiryDate" > ${t}::date THEN "quantity" END) AS units,
        SUM(CASE WHEN NOT "isActive" OR "expiryDate" <= ${t}::date THEN "quantity" END) AS "expiredUnits"
      FROM "InventoryBatch" WHERE "pharmacyId" = ${u.pharmacyId} AND "quantity" > 0`;
    const lowStock = await this.products.lowStockIds(u.pharmacyId);
    return {
      sellableValue: (val?.sellable ?? new Prisma.Decimal(0)).toFixed(2),
      unsellableValue: (val?.expired ?? new Prisma.Decimal(0)).toFixed(2),
      sellableUnits: Number(val?.units ?? 0),
      unsellableUnits: Number(val?.expiredUnits ?? 0),
      lowStockCount: lowStock.length,
      valuationMethod: 'Sum of remaining quantity × batch unit cost',
    };
  }

  async adjust(u: AuthUser, dto: AdjustmentDto) {
    return this.prisma.$transaction(async (tx) => {
      const batch = await this.stock.change(tx, u.pharmacyId, dto.batchId, dto.quantityChange, 'ADJUSTMENT', { userId: u.id, reason: dto.reason, referenceType: 'ADJUSTMENT' });
      await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'inventory.adjusted', entityType: 'InventoryBatch', entityId: batch.id, metadata: { quantityChange: dto.quantityChange, reason: dto.reason } }, tx);
      return batch;
    });
  }

  async writeOff(u: AuthUser, batchId: string, dto: WriteOffDto) {
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.inventoryBatch.findFirst({ where: { id: batchId, pharmacyId: u.pharmacyId } });
      if (!batch) throw new NotFoundException('Batch not found');
      const qty = dto.quantity ?? batch.quantity;
      if (qty <= 0) throw new BadRequestException('Batch is already empty');
      const updated = await this.stock.change(tx, u.pharmacyId, batchId, -qty, 'WRITE_OFF', { userId: u.id, reason: dto.reason, referenceType: 'WRITE_OFF' });
      await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'inventory.written_off', entityType: 'InventoryBatch', entityId: batchId, metadata: { quantity: qty, reason: dto.reason, value: batch.unitCost.mul(qty).toFixed(2) } }, tx);
      return updated;
    });
  }

  async setStatus(u: AuthUser, batchId: string, dto: BatchStatusDto) {
    const batch = await this.prisma.inventoryBatch.findFirst({ where: { id: batchId, pharmacyId: u.pharmacyId } });
    if (!batch) throw new NotFoundException('Batch not found');
    const updated = await this.prisma.inventoryBatch.update({ where: { id: batchId }, data: { isActive: dto.isActive } });
    await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: dto.isActive ? 'inventory.batch_released' : 'inventory.batch_quarantined', entityType: 'InventoryBatch', entityId: batchId, metadata: { reason: dto.reason } });
    return updated;
  }

  async expirySummary(u: AuthUser) {
    const today = await this.today(u.pharmacyId);
    const t = dateOnly(today);
    const bucket = async (gt: Date | null, lte: Date) => {
      const r = await this.prisma.inventoryBatch.aggregate({ where: { pharmacyId: u.pharmacyId, quantity: { gt: 0 }, expiryDate: { ...(gt && { gt }), lte } }, _count: true, _sum: { quantity: true } });
      return { batches: r._count, units: r._sum.quantity ?? 0 };
    };
    return {
      today,
      expired: await bucket(null, t),
      within30: await bucket(t, dateOnly(addDays(today, 30))),
      within60: await bucket(t, dateOnly(addDays(today, 60))),
      within90: await bucket(t, dateOnly(addDays(today, 90))),
    };
  }
}

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('inventory')
class InventoryController {
  constructor(private s: InventoryService) {}

  @Get('overview') @RequirePermissions('inventory.view') overview(@CurrentUser() u: AuthUser) { return this.s.overview(u); }
  @Get('expiry-summary') @RequirePermissions('inventory.view') expiry(@CurrentUser() u: AuthUser) { return this.s.expirySummary(u); }

  @Get('batches') @RequirePermissions('inventory.view')
  async batches(@CurrentUser() u: AuthUser, @Query() q: BatchQuery, @Res({ passthrough: true }) res: Response) {
    if (q.format === 'csv') return this.s.batchCsv(u, q, res);
    return this.s.batches(u, q);
  }

  @Get('movements') @RequirePermissions('inventory.view') movements(@CurrentUser() u: AuthUser, @Query() q: MovementQuery) { return this.s.movements(u, q); }
  @Post('adjustments') @RequirePermissions('inventory.adjust') adjust(@CurrentUser() u: AuthUser, @Body() dto: AdjustmentDto) { return this.s.adjust(u, dto); }
  @Post('batches/:id/write-off') @RequirePermissions('inventory.writeoff') writeOff(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: WriteOffDto) { return this.s.writeOff(u, id, dto); }
  @Patch('batches/:id/status') @RequirePermissions('inventory.adjust') status(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: BatchStatusDto) { return this.s.setStatus(u, id, dto); }
}

@Module({ imports: [ProductsModule], controllers: [InventoryController], providers: [InventoryService, StockService], exports: [StockService, InventoryService] })
export class InventoryModule {}
