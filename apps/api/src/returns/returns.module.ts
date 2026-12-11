import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { PaymentMethod, Prisma, ReturnDisposition } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { dateOnly, dayRange, todayInTz } from '../common/dates';
import { D, round2, sum } from '../common/money';
import { page, paginate, PageQuery } from '../common/pagination';
import { InventoryModule } from '../inventory/inventory.module';
import { StockService } from '../inventory/stock.service';
import { PrismaService } from '../prisma/prisma.service';

class ReturnItemDto {
  @ApiProperty() @IsUUID() saleItemId: string;
  @ApiProperty() @IsInt() @Min(1) quantity: number;
  @ApiProperty({ description: 'Request restocking. Ignored (quarantined) when the batch is expired or inactive.' }) @IsBoolean() restock: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class ReturnDto {
  @ApiProperty() @IsUUID() saleId: string;
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(500) reason: string;
  @ApiPropertyOptional({ enum: PaymentMethod }) @IsOptional() @IsEnum(PaymentMethod) refundMethod: PaymentMethod = 'CASH';
  @ApiProperty({ type: [ReturnItemDto] }) @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => ReturnItemDto) items: ReturnItemDto[];
}
class ReturnQuery extends PageQuery {
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
}

@Injectable()
export class ReturnsService {
  constructor(private prisma: PrismaService, private stock: StockService, private audit: AuditService) {}

  /**
   * Refund per line = quantity × unitPrice × (sale.total / sale.subtotal), i.e. the sale-level
   * discount is shared proportionally. The original sale and its items are never edited, except
   * the returnedQuantity counter which guards against returning more than was sold.
   */
  async create(u: AuthUser, dto: ReturnDto) {
    const ids = dto.items.map((i) => i.saleItemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Each sale line may appear only once');
    return this.prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({ where: { id: dto.saleId, pharmacyId: u.pharmacyId }, include: { items: { include: { batch: true } }, returns: true } });
      if (!sale) throw new NotFoundException('Sale not found');
      const ph = await tx.pharmacy.findUniqueOrThrow({ where: { id: u.pharmacyId } });
      const today = dateOnly(todayInTz(ph.timezone));
      const ratio = sale.subtotal.gt(0) ? sale.total.div(sale.subtotal) : D(0);
      const { returnSeq } = await tx.pharmacy.update({ where: { id: u.pharmacyId }, data: { returnSeq: { increment: 1 } }, select: { returnSeq: true } });

      const lines = [];
      for (const i of dto.items) {
        const si = sale.items.find((x) => x.id === i.saleItemId);
        if (!si) throw new BadRequestException('Sale line does not belong to this sale');
        const updated = await tx.$executeRaw`UPDATE "SaleItem" SET "returnedQuantity" = "returnedQuantity" + ${i.quantity} WHERE "id" = ${si.id} AND "returnedQuantity" + ${i.quantity} <= "quantity"`;
        if (updated !== 1) throw new ConflictException(`Cannot return ${i.quantity} of "${si.productNameAr}": only ${si.quantity - si.returnedQuantity} remaining`);
        const safe = si.batch.isActive && si.batch.expiryDate > today;
        const disposition: ReturnDisposition = i.restock && safe ? 'RESTOCKED' : 'QUARANTINED';
        lines.push({ si, qty: i.quantity, disposition, note: i.note ?? (i.restock && !safe ? 'Batch expired or inactive: not restocked, needs review' : undefined), refund: round2(si.unitPrice.mul(i.quantity).mul(ratio)) });
      }
      // Never refund more than what was paid, even after rounding across several returns.
      const already = sum(sale.returns.map((r) => r.refundAmount));
      let refund = sum(lines.map((l) => l.refund));
      if (already.plus(refund).gt(sale.total)) refund = sale.total.minus(already);

      const ret = await tx.saleReturn.create({
        data: {
          pharmacyId: u.pharmacyId, number: returnSeq, saleId: sale.id, reason: dto.reason, refundAmount: refund, refundMethod: dto.refundMethod, createdById: u.id,
          items: { create: lines.map((l) => ({ saleItemId: l.si.id, quantity: l.qty, refundAmount: l.refund, unitCost: l.si.unitCost, disposition: l.disposition, note: l.note })) },
        },
        include: { items: true },
      });
      for (const l of lines.filter((x) => x.disposition === 'RESTOCKED')) {
        await this.stock.change(tx, u.pharmacyId, l.si.batchId, l.qty, 'RETURN', { userId: u.id, referenceType: 'RETURN', referenceId: ret.id, reason: dto.reason });
      }
      await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'sale.returned', entityType: 'SaleReturn', entityId: ret.id, metadata: { saleId: sale.id, refund: refund.toFixed(2), quarantined: lines.filter((l) => l.disposition === 'QUARANTINED').length } }, tx);
      return ret;
    });
  }

  async list(u: AuthUser, q: ReturnQuery) {
    const tz = (await this.prisma.pharmacy.findUniqueOrThrow({ where: { id: u.pharmacyId } })).timezone;
    const where: Prisma.SaleReturnWhereInput = { pharmacyId: u.pharmacyId };
    if (q.from || q.to) where.createdAt = dayRange(q.from ?? '2000-01-01', q.to ?? todayInTz(tz), tz);
    if (q.search && /^\d+$/.test(q.search)) where.OR = [{ number: Number(q.search) }, { sale: { number: Number(q.search) } }];
    const [items, total] = await Promise.all([
      this.prisma.saleReturn.findMany({ where, orderBy: { createdAt: 'desc' }, include: { sale: { select: { id: true, number: true } }, _count: { select: { items: true } } }, ...paginate(q) }),
      this.prisma.saleReturn.count({ where }),
    ]);
    return page(items, total, q);
  }

  async get(u: AuthUser, id: string) {
    const r = await this.prisma.saleReturn.findFirst({ where: { id, pharmacyId: u.pharmacyId }, include: { sale: { select: { id: true, number: true, total: true, createdAt: true } }, items: { include: { saleItem: true } } } });
    if (!r) throw new NotFoundException('Return not found');
    return r;
  }
}

@ApiTags('returns')
@ApiBearerAuth()
@Controller('returns')
class ReturnsController {
  constructor(private s: ReturnsService) {}
  @Post() @RequirePermissions('returns.create') create(@CurrentUser() u: AuthUser, @Body() dto: ReturnDto) { return this.s.create(u, dto); }
  @Get() @RequirePermissions('returns.view') list(@CurrentUser() u: AuthUser, @Query() q: ReturnQuery) { return this.s.list(u, q); }
  @Get(':id') @RequirePermissions('returns.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.get(u, id); }
}

@Module({ imports: [InventoryModule], controllers: [ReturnsController], providers: [ReturnsService] })
export class ReturnsModule {}
