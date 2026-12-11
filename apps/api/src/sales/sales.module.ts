import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { PaymentMethod, Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { dateOnly, dayRange, todayInTz } from '../common/dates';
import { D, round2, sum } from '../common/money';
import { page, paginate, PageQuery } from '../common/pagination';
import { InventoryModule } from '../inventory/inventory.module';
import { StockService } from '../inventory/stock.service';
import { PrismaService, Tx } from '../prisma/prisma.service';

class SaleItemDto {
  @ApiProperty() @IsUUID() productId: string;
  @ApiProperty() @IsInt() @Min(1) quantity: number;
}
export class QuoteDto {
  @ApiProperty({ type: [SaleItemDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => SaleItemDto) items: SaleItemDto[];
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) discount?: number;
}
export class SaleDto extends QuoteDto {
  @ApiProperty({ enum: PaymentMethod }) @IsEnum(PaymentMethod) paymentMethod: PaymentMethod;
  @ApiPropertyOptional({ description: 'Cash tendered; defaults to the total' }) @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) amountPaid?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) paymentReference?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) customerName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) customerPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
}
class SaleQuery extends PageQuery {
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() cashierId?: string;
}

@Injectable()
export class SalesService {
  constructor(private prisma: PrismaService, private stock: StockService, private audit: AuditService) {}

  /**
   * Builds the priced FEFO allocation for a cart. Price per unit = batch selling price if set,
   * else the product selling price. total = subtotal − discount.
   */
  async buildQuote(tx: Tx, u: AuthUser, dto: QuoteDto) {
    const ph = await tx.pharmacy.findUniqueOrThrow({ where: { id: u.pharmacyId } });
    const today = dateOnly(todayInTz(ph.timezone));
    const merged = new Map<string, number>();
    dto.items.forEach((i) => merged.set(i.productId, (merged.get(i.productId) ?? 0) + i.quantity));
    const products = await tx.product.findMany({ where: { id: { in: [...merged.keys()] }, pharmacyId: u.pharmacyId } });
    if (products.length !== merged.size) throw new BadRequestException('One or more products were not found');
    const inactive = products.find((p) => !p.isActive || p.archivedAt);
    if (inactive) throw new BadRequestException(`Product "${inactive.nameAr}" is inactive and cannot be sold`);

    const lines = [];
    for (const p of products) {
      const plan = await this.stock.allocateFefo(tx, u.pharmacyId, p.id, merged.get(p.id)!, today);
      for (const a of plan) {
        const unitPrice = a.batch.sellingPrice ?? p.sellingPrice;
        lines.push({ product: p, batch: a.batch, quantity: a.quantity, unitPrice, unitCost: a.batch.unitCost, lineTotal: round2(unitPrice.mul(a.quantity)) });
      }
    }
    const subtotal = sum(lines.map((l) => l.lineTotal));
    const discount = D(dto.discount ?? 0);
    if (discount.gt(0)) {
      if (!u.permissions.includes('sales.discount')) throw new ForbiddenException('You are not allowed to apply discounts');
      const max = round2(subtotal.mul(ph.maxDiscountPercent).div(100));
      if (discount.gt(max)) throw new BadRequestException(`Discount exceeds the allowed maximum of ${ph.maxDiscountPercent}% (${max.toFixed(2)})`);
    }
    const total = subtotal.minus(discount);
    const totalCost = sum(lines.map((l) => l.unitCost.mul(l.quantity)));
    return { lines, subtotal, discount, total, totalCost };
  }

  async quote(u: AuthUser, dto: QuoteDto) {
    const q = await this.buildQuote(this.prisma, u, dto);
    return {
      lines: q.lines.map((l) => ({ productId: l.product.id, nameAr: l.product.nameAr, nameEn: l.product.nameEn, batchId: l.batch.id, batchNumber: l.batch.batchNumber, expiryDate: l.batch.expiryDate, quantity: l.quantity, unitPrice: l.unitPrice.toFixed(2), lineTotal: l.lineTotal.toFixed(2) })),
      subtotal: q.subtotal.toFixed(2), discount: q.discount.toFixed(2), total: q.total.toFixed(2),
    };
  }

  async create(u: AuthUser, dto: SaleDto) {
    const sale = await this.prisma.$transaction(async (tx) => {
      const q = await this.buildQuote(tx, u, dto);
      const paid = dto.paymentMethod === 'CASH' && dto.amountPaid !== undefined ? D(dto.amountPaid) : q.total;
      if (paid.lt(q.total)) throw new BadRequestException('Amount paid is less than the total');
      const { saleSeq } = await tx.pharmacy.update({ where: { id: u.pharmacyId }, data: { saleSeq: { increment: 1 } }, select: { saleSeq: true } });
      const sale = await tx.sale.create({
        data: {
          pharmacyId: u.pharmacyId, number: saleSeq, cashierId: u.id, customerName: dto.customerName, customerPhone: dto.customerPhone, notes: dto.notes,
          subtotal: q.subtotal, discount: q.discount, total: q.total, totalCost: round2(q.totalCost), amountPaid: paid, changeDue: paid.minus(q.total),
          items: {
            create: q.lines.map((l) => ({
              productId: l.product.id, batchId: l.batch.id, productNameAr: l.product.nameAr, productNameEn: l.product.nameEn,
              batchNumber: l.batch.batchNumber, expiryDate: l.batch.expiryDate, quantity: l.quantity, unitPrice: l.unitPrice, unitCost: l.unitCost, lineTotal: l.lineTotal,
            })),
          },
          payments: { create: { pharmacyId: u.pharmacyId, method: dto.paymentMethod, amount: q.total, reference: dto.paymentReference } },
        },
      });
      // Decrement after the sale row exists so the movement can reference it. Conditional
      // updates inside change() throw (and roll back everything) if another sale got there first.
      for (const l of q.lines) {
        await this.stock.change(tx, u.pharmacyId, l.batch.id, -l.quantity, 'SALE', { userId: u.id, referenceType: 'SALE', referenceId: sale.id });
      }
      await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'sale.completed', entityType: 'Sale', entityId: sale.id, metadata: { number: sale.number, total: q.total.toFixed(2) } }, tx);
      return sale;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 20_000 });
    return this.get(u, sale.id);
  }

  private visibility(u: AuthUser): Prisma.SaleWhereInput {
    return u.permissions.includes('sales.viewAll') ? { pharmacyId: u.pharmacyId } : { pharmacyId: u.pharmacyId, cashierId: u.id };
  }

  async list(u: AuthUser, q: SaleQuery) {
    const tz = (await this.prisma.pharmacy.findUniqueOrThrow({ where: { id: u.pharmacyId } })).timezone;
    const where: Prisma.SaleWhereInput = { ...this.visibility(u) };
    if (q.cashierId && u.permissions.includes('sales.viewAll')) where.cashierId = q.cashierId;
    if (q.from || q.to) where.createdAt = dayRange(q.from ?? '2000-01-01', q.to ?? todayInTz(tz), tz);
    if (q.search) where.OR = [...(/^\d+$/.test(q.search) ? [{ number: Number(q.search) }] : []), { customerName: { contains: q.search, mode: 'insensitive' } }, { customerPhone: { contains: q.search } }];
    const [items, total] = await Promise.all([
      this.prisma.sale.findMany({ where, orderBy: { createdAt: 'desc' }, include: { cashier: { select: { id: true, name: true } }, payments: true, _count: { select: { items: true, returns: true } } }, ...paginate(q) }),
      this.prisma.sale.count({ where }),
    ]);
    return page(items, total, q);
  }

  async get(u: AuthUser, id: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, ...this.visibility(u) },
      include: {
        cashier: { select: { id: true, name: true } }, items: true, payments: true,
        returns: { include: { items: true }, orderBy: { createdAt: 'asc' } },
        pharmacy: { select: { name: true, nameEn: true, phone: true, address: true, currency: true, invoiceFooter: true } },
      },
    });
    if (!sale) throw new NotFoundException('Sale not found');
    const refunded = sum(sale.returns.map((r) => r.refundAmount));
    return { ...sale, refundedAmount: refunded.toFixed(2), netTotal: sale.total.minus(refunded).toFixed(2) };
  }
}

@ApiTags('sales')
@ApiBearerAuth()
@Controller('sales')
class SalesController {
  constructor(private s: SalesService) {}
  @Post('quote') @HttpCode(200) @RequirePermissions('sales.create') quote(@CurrentUser() u: AuthUser, @Body() dto: QuoteDto) { return this.s.quote(u, dto); }
  @Post() @RequirePermissions('sales.create') create(@CurrentUser() u: AuthUser, @Body() dto: SaleDto) { return this.s.create(u, dto); }
  @Get() @RequirePermissions('sales.view') list(@CurrentUser() u: AuthUser, @Query() q: SaleQuery) { return this.s.list(u, q); }
  @Get(':id') @RequirePermissions('sales.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.get(u, id); }
}

@Module({ imports: [InventoryModule], controllers: [SalesController], providers: [SalesService], exports: [SalesService] })
export class SalesModule {}

