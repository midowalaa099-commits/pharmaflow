import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags, PartialType } from '@nestjs/swagger';
import { PaymentMethod, Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { page, paginate, PageQuery } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';

class SupplierDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(150) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(250) address?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
class UpdateSupplierDto extends PartialType(SupplierDto) {}
class SupplierPaymentDto {
  @ApiProperty() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) amount: number;
  @ApiPropertyOptional({ enum: PaymentMethod }) @IsOptional() @IsEnum(PaymentMethod) method: PaymentMethod = 'CASH';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string;
}

@Injectable()
class SuppliersService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async list(u: AuthUser, q: PageQuery) {
    const where: Prisma.SupplierWhereInput = { pharmacyId: u.pharmacyId, ...(q.search && { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { phone: { contains: q.search } }] }) };
    const [items, total] = await Promise.all([
      this.prisma.supplier.findMany({ where, orderBy: { name: 'asc' }, ...paginate(q) }),
      this.prisma.supplier.count({ where }),
    ]);
    return page(items, total, q);
  }

  async get(u: AuthUser, id: string) {
    const s = await this.prisma.supplier.findFirst({
      where: { id, pharmacyId: u.pharmacyId },
      include: {
        purchases: { orderBy: { purchaseDate: 'desc' }, take: 20, select: { id: true, number: true, status: true, total: true, paidAmount: true, purchaseDate: true, invoiceRef: true } },
        payments: { orderBy: { paidAt: 'desc' }, take: 20 },
      },
    });
    if (!s) throw new NotFoundException('Supplier not found');
    return s;
  }

  create(u: AuthUser, dto: SupplierDto) {
    return this.prisma.supplier.create({ data: { ...dto, pharmacyId: u.pharmacyId } });
  }

  async update(u: AuthUser, id: string, dto: UpdateSupplierDto) {
    await this.get(u, id);
    return this.prisma.supplier.update({ where: { id }, data: dto });
  }

  async pay(u: AuthUser, id: string, dto: SupplierPaymentDto) {
    return this.prisma.$transaction(async (tx) => {
      // Conditional decrement keeps the balance from going negative under concurrent payments.
      const { count } = await tx.supplier.updateMany({ where: { id, pharmacyId: u.pharmacyId, balance: { gte: dto.amount } }, data: { balance: { decrement: dto.amount } } });
      if (count !== 1) {
        if (!(await tx.supplier.findFirst({ where: { id, pharmacyId: u.pharmacyId } }))) throw new NotFoundException('Supplier not found');
        throw new BadRequestException('Payment exceeds the outstanding balance');
      }
      const payment = await tx.supplierPayment.create({ data: { pharmacyId: u.pharmacyId, supplierId: id, amount: dto.amount, method: dto.method, note: dto.note, createdById: u.id } });
      await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'supplier.payment_recorded', entityType: 'Supplier', entityId: id, metadata: { amount: dto.amount, method: dto.method } }, tx);
      return payment;
    });
  }
}

@ApiTags('suppliers')
@ApiBearerAuth()
@Controller('suppliers')
class SuppliersController {
  constructor(private s: SuppliersService) {}
  @Get() @RequirePermissions('suppliers.view') list(@CurrentUser() u: AuthUser, @Query() q: PageQuery) { return this.s.list(u, q); }
  @Get(':id') @RequirePermissions('suppliers.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.get(u, id); }
  @Post() @RequirePermissions('suppliers.manage') create(@CurrentUser() u: AuthUser, @Body() dto: SupplierDto) { return this.s.create(u, dto); }
  @Patch(':id') @RequirePermissions('suppliers.manage') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSupplierDto) { return this.s.update(u, id, dto); }
  @Post(':id/payments') @RequirePermissions('suppliers.manage') pay(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SupplierPaymentDto) { return this.s.pay(u, id, dto); }
}

@Module({ controllers: [SuppliersController], providers: [SuppliersService] })
export class SuppliersModule {}
