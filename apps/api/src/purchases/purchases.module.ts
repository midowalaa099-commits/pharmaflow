import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Prisma, PurchaseStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { dateOnly, dayRange, todayInTz } from '../common/dates';
import { D, round2, sum } from '../common/money';
import { page, paginate, PageQuery } from '../common/pagination';
import { InventoryModule } from '../inventory/inventory.module';
import { StockService } from '../inventory/stock.service';
import { PrismaService } from '../prisma/prisma.service';

class PurchaseItemDto {
  @ApiProperty() @IsUUID() productId: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(64) batchNumber: string;
  @ApiProperty({ example: '2027-06-30' }) @IsDateString() expiryDate: string;
  @ApiProperty() @IsInt() @Min(1) quantity: number;
  @ApiProperty() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) unitCost: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) sellingPrice?: number;
}
export class PurchaseDto {
  @ApiProperty() @IsUUID() supplierId: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) invoiceRef?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() purchaseDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) discount?: number;
  @ApiPropertyOptional({ description: 'Amount paid to the supplier on confirmation' }) @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) paidAmount?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @ApiProperty({ type: [PurchaseItemDto] }) @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => PurchaseItemDto) items: PurchaseItemDto[];
}
class PurchaseQuery extends PageQuery {
  @ApiPropertyOptional({ enum: PurchaseStatus }) @IsOptional() @IsEnum(PurchaseStatus) status?: PurchaseStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() supplierId?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
}

/** total = Σ(quantity × unitCost) − discount. All arithmetic in Decimal. */
export function purchaseTotals(dto: Pick<PurchaseDto, 'items' | 'discount' | 'paidAmount'>) {
  const lines = dto.items.map((i) => round2(D(i.unitCost).mul(i.quantity)));
  const subtotal = sum(lines);
  const discount = D(dto.discount ?? 0);
  if (discount.gt(subtotal)) throw new BadRequestException('Discount cannot exceed the subtotal');
  const total = subtotal.minus(discount);
  const paid = D(dto.paidAmount ?? 0);
  if (paid.gt(total)) throw new BadRequestException('Paid amount cannot exceed the invoice total');
  return { lines, subtotal, discount, total, paid };
}

@Injectable()
export class PurchasesService {
  constructor(private prisma: PrismaService, private stock: StockService, private audit: AuditService) {}

  private async validateRefs(u: AuthUser, dto: PurchaseDto) {
    const supplier = await this.prisma.supplier.findFirst({ where: { id: dto.supplierId, pharmacyId: u.pharmacyId } });
    if (!supplier) throw new BadRequestException('Supplier not found');
    const ids = [...new Set(dto.items.map((i) => i.productId))];
    const count = await this.prisma.product.count({ where: { id: { in: ids }, pharmacyId: u.pharmacyId, archivedAt: null } });
    if (count !== ids.length) throw new BadRequestException('One or more products were not found');
  }

  private itemsData(dto: PurchaseDto, lines: Prisma.Decimal[]) {
    return dto.items.map((i, idx) => ({
      productId: i.productId, batchNumber: i.batchNumber.trim(), expiryDate: dateOnly(i.expiryDate.slice(0, 10)), quantity: i.quantity,
      unitCost: i.unitCost, sellingPrice: i.sellingPrice ?? null, lineTotal: lines[idx],
    }));
  }

  async create(u: AuthUser, dto: PurchaseDto) {
    await this.validateRefs(u, dto);
    const t = purchaseTotals(dto);
    return this.prisma.$transaction(async (tx) => {
      const { purchaseSeq } = await tx.pharmacy.update({ where: { id: u.pharmacyId }, data: { purchaseSeq: { increment: 1 } }, select: { purchaseSeq: true } });
      const p = await tx.purchase.create({
        data: {
          pharmacyId: u.pharmacyId, number: purchaseSeq, supplierId: dto.supplierId, invoiceRef: dto.invoiceRef, notes: dto.notes,
          purchaseDate: dto.purchaseDate ? new Date(dto.purchaseDate) : new Date(),
          subtotal: t.subtotal, discount: t.discount, total: t.total, paidAmount: t.paid, createdById: u.id,
          items: { create: this.itemsData(dto, t.lines) },
        },
        include: { items: true },
      });
      await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'purchase.draft_created', entityType: 'Purchase', entityId: p.id }, tx);
      return p;
    });
  }

  async update(u: AuthUser, id: string, dto: PurchaseDto) {
    await this.validateRefs(u, dto);
    const t = purchaseTotals(dto);
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.purchase.updateMany({
        where: { id, pharmacyId: u.pharmacyId, status: 'DRAFT' },
        data: { supplierId: dto.supplierId, invoiceRef: dto.invoiceRef, notes: dto.notes, purchaseDate: dto.purchaseDate ? new Date(dto.purchaseDate) : undefined, subtotal: t.subtotal, discount: t.discount, total: t.total, paidAmount: t.paid },
      });
      if (count !== 1) throw new ConflictException('Only draft purchases can be edited');
      await tx.purchaseItem.deleteMany({ where: { purchaseId: id } });
      await tx.purchaseItem.createMany({ data: this.itemsData(dto, t.lines).map((i) => ({ ...i, purchaseId: id })) });
      return tx.purchase.findUniqueOrThrow({ where: { id }, include: { items: true } });
    });
  }

  /** Confirmation is the only step that touches stock: one batch + one PURCHASE movement per line. */
  async confirm(u: AuthUser, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const ph = await tx.pharmacy.findUniqueOrThrow({ where: { id: u.pharmacyId } });
      const { count } = await tx.purchase.updateMany({ where: { id, pharmacyId: u.pharmacyId, status: 'DRAFT' }, data: { status: 'CONFIRMED', confirmedById: u.id, confirmedAt: new Date() } });
      if (count !== 1) {
        if (!(await tx.purchase.findFirst({ where: { id, pharmacyId: u.pharmacyId } }))) throw new NotFoundException('Purchase not found');
        throw new ConflictException('Purchase is not a draft');
      }
      const p = await tx.purchase.findUniqueOrThrow({ where: { id }, include: { items: true } });
      const today = dateOnly(todayInTz(ph.timezone));
      for (const item of p.items) {
        if (item.expiryDate <= today) throw new BadRequestException(`Batch ${item.batchNumber} is already expired and cannot be received`);
        await this.stock.receive(tx, {
          pharmacyId: u.pharmacyId, productId: item.productId, supplierId: p.supplierId, purchaseItemId: item.id,
          batchNumber: item.batchNumber, expiryDate: item.expiryDate, quantity: item.quantity, unitCost: item.unitCost, sellingPrice: item.sellingPrice,
        }, { userId: u.id, referenceType: 'PURCHASE', referenceId: p.id });
        // Keep the product's reference cost in line with the latest confirmed purchase.
        await tx.product.update({ where: { id: item.productId }, data: { purchasePrice: item.unitCost } });
      }
      await tx.supplier.update({ where: { id: p.supplierId }, data: { balance: { increment: p.total.minus(p.paidAmount) } } });
      if (p.paidAmount.gt(0)) {
        await tx.supplierPayment.create({ data: { pharmacyId: u.pharmacyId, supplierId: p.supplierId, amount: p.paidAmount, note: `Paid on purchase #${p.number}`, createdById: u.id } });
      }
      await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'purchase.confirmed', entityType: 'Purchase', entityId: id, metadata: { total: p.total.toFixed(2), items: p.items.length } }, tx);
      return this.get(u, id, tx);
    }, { timeout: 30_000 });
  }

  async cancel(u: AuthUser, id: string) {
    const { count } = await this.prisma.purchase.updateMany({ where: { id, pharmacyId: u.pharmacyId, status: 'DRAFT' }, data: { status: 'CANCELLED' } });
    if (count !== 1) throw new ConflictException('Only draft purchases can be cancelled');
    await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'purchase.cancelled', entityType: 'Purchase', entityId: id });
    return this.get(u, id);
  }

  async list(u: AuthUser, q: PurchaseQuery) {
    const tz = (await this.prisma.pharmacy.findUniqueOrThrow({ where: { id: u.pharmacyId } })).timezone;
    const where: Prisma.PurchaseWhereInput = { pharmacyId: u.pharmacyId, status: q.status, supplierId: q.supplierId };
    if (q.from || q.to) where.purchaseDate = dayRange(q.from ?? '2000-01-01', q.to ?? todayInTz(tz), tz);
    if (q.search) where.OR = [{ invoiceRef: { contains: q.search, mode: 'insensitive' } }, { supplier: { name: { contains: q.search, mode: 'insensitive' } } }, ...(/^\d+$/.test(q.search) ? [{ number: Number(q.search) }] : [])];
    const [items, total] = await Promise.all([
      this.prisma.purchase.findMany({ where, include: { supplier: { select: { id: true, name: true } }, _count: { select: { items: true } } }, orderBy: { number: 'desc' }, ...paginate(q) }),
      this.prisma.purchase.count({ where }),
    ]);
    return page(items, total, q);
  }

  async get(u: AuthUser, id: string, tx: Prisma.TransactionClient = this.prisma) {
    const p = await tx.purchase.findFirst({
      where: { id, pharmacyId: u.pharmacyId },
      include: { supplier: true, items: { include: { product: { select: { id: true, nameAr: true, nameEn: true, sku: true } }, batch: { select: { id: true, quantity: true } } } } },
    });
    if (!p) throw new NotFoundException('Purchase not found');
    return p;
  }
}

@ApiTags('purchases')
@ApiBearerAuth()
@Controller('purchases')
class PurchasesController {
  constructor(private s: PurchasesService) {}
  @Get() @RequirePermissions('purchases.view') list(@CurrentUser() u: AuthUser, @Query() q: PurchaseQuery) { return this.s.list(u, q); }
  @Get(':id') @RequirePermissions('purchases.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.get(u, id); }
  @Post() @RequirePermissions('purchases.manage') create(@CurrentUser() u: AuthUser, @Body() dto: PurchaseDto) { return this.s.create(u, dto); }
  @Put(':id') @RequirePermissions('purchases.manage') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PurchaseDto) { return this.s.update(u, id, dto); }
  @Post(':id/confirm') @RequirePermissions('purchases.confirm') confirm(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.confirm(u, id); }
  @Post(':id/cancel') @RequirePermissions('purchases.manage') cancel(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.cancel(u, id); }
}

@Module({ imports: [InventoryModule], controllers: [PurchasesController], providers: [PurchasesService], exports: [PurchasesService] })
export class PurchasesModule {}
