import { Body, Controller, Delete, Get, HttpCode, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { Response } from 'express';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { sendCsv } from '../common/csv';
import { dateOnly } from '../common/dates';
import { PrismaService } from '../prisma/prisma.service';
import { ProductsModule } from '../products/products.module';
import { ReportsService } from './reports.service';

class RangeQuery {
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional({ enum: ['csv'] }) @IsOptional() @IsIn(['csv']) format?: string;
}
class SalesQuery extends RangeQuery {
  @ApiPropertyOptional({ enum: ['day', 'week', 'month'] }) @IsOptional() @IsIn(['day', 'week', 'month']) groupBy: 'day' | 'week' | 'month' = 'day';
}
class ProductsQuery extends RangeQuery {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) limit = 50;
  @ApiPropertyOptional({ enum: ['quantity', 'revenue'] }) @IsOptional() @IsIn(['quantity', 'revenue']) order: 'quantity' | 'revenue' = 'quantity';
}
class ExpiryQuery extends RangeQuery {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(730) days = 90;
}
class ExpenseDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(60) category: string;
  @ApiProperty() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) amount: number;
  @ApiProperty() @IsDateString() date: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string;
}

const iso = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]));

@ApiTags('reports')
@ApiBearerAuth()
@Controller()
class ReportsController {
  constructor(private r: ReportsService, private prisma: PrismaService, private audit: AuditService) {}

  @Get('dashboard') @RequirePermissions('dashboard.view')
  async dashboard(@CurrentUser() u: AuthUser) {
    const d = await this.r.dashboard(u.pharmacyId);
    // Profit figures are financial data: hide them from roles without reports.financial.
    if (!u.permissions.includes('reports.financial')) return { ...d, todayGrossProfit: null };
    return d;
  }

  @Get('reports/summary') @RequirePermissions('reports.financial')
  summary(@CurrentUser() u: AuthUser, @Query() q: RangeQuery) { return this.r.financialSummary(u.pharmacyId, q); }

  @Get('reports/sales') @RequirePermissions('reports.view')
  async sales(@CurrentUser() u: AuthUser, @Query() q: SalesQuery, @Res({ passthrough: true }) res: Response) {
    const rows = await this.r.salesSeries(u.pharmacyId, q, q.groupBy);
    const out = u.permissions.includes('reports.financial') ? rows : rows.map(({ cost, grossProfit, ...x }) => x);
    return q.format === 'csv' ? sendCsv(res, `sales-${q.groupBy}.csv`, out) : out;
  }

  @Get('reports/products') @RequirePermissions('reports.view')
  async products(@CurrentUser() u: AuthUser, @Query() q: ProductsQuery, @Res({ passthrough: true }) res: Response) {
    const data = await this.r.productPerformance(u.pharmacyId, q, q.limit, q.order);
    if (!u.permissions.includes('reports.financial')) data.items = data.items.map(({ cost, grossProfit, ...x }) => x) as typeof data.items;
    return q.format === 'csv' ? sendCsv(res, 'product-performance.csv', data.items) : data;
  }

  @Get('reports/low-stock') @RequirePermissions('reports.view')
  async lowStock(@CurrentUser() u: AuthUser, @Query() q: RangeQuery, @Res({ passthrough: true }) res: Response) {
    const rows = await this.r.lowStock(u.pharmacyId);
    return q.format === 'csv' ? sendCsv(res, 'low-stock.csv', rows) : rows;
  }

  @Get('reports/expiry') @RequirePermissions('reports.view')
  async expiry(@CurrentUser() u: AuthUser, @Query() q: ExpiryQuery, @Res({ passthrough: true }) res: Response) {
    const rows = await this.r.expiring(u.pharmacyId, q.days);
    return q.format === 'csv' ? sendCsv(res, 'expiry.csv', rows) : rows;
  }

  @Get('reports/purchases') @RequirePermissions('reports.view', 'purchases.view')
  async purchases(@CurrentUser() u: AuthUser, @Query() q: RangeQuery, @Res({ passthrough: true }) res: Response) {
    const data = await this.r.purchases(u.pharmacyId, q);
    return q.format === 'csv' ? sendCsv(res, 'purchases.csv', data.items.map(iso)) : data;
  }

  @Get('reports/returns') @RequirePermissions('reports.view')
  async returns(@CurrentUser() u: AuthUser, @Query() q: RangeQuery, @Res({ passthrough: true }) res: Response) {
    const data = await this.r.returns(u.pharmacyId, q);
    return q.format === 'csv' ? sendCsv(res, 'returns.csv', data.items.map(iso)) : data;
  }

  @Get('expenses') @RequirePermissions('reports.financial')
  expenses(@CurrentUser() u: AuthUser, @Query() q: RangeQuery) {
    return this.prisma.expense.findMany({
      where: { pharmacyId: u.pharmacyId, ...(q.from && q.to && { date: { gte: dateOnly(q.from), lte: dateOnly(q.to) } }) },
      orderBy: { date: 'desc' }, take: 200,
    });
  }

  @Post('expenses') @RequirePermissions('expenses.manage')
  async addExpense(@CurrentUser() u: AuthUser, @Body() dto: ExpenseDto) {
    const e = await this.prisma.expense.create({ data: { ...dto, date: dateOnly(dto.date.slice(0, 10)), pharmacyId: u.pharmacyId, createdById: u.id } });
    await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'expense.created', entityType: 'Expense', entityId: e.id, metadata: { amount: dto.amount } });
    return e;
  }

  @Delete('expenses/:id') @HttpCode(204) @RequirePermissions('expenses.manage')
  async deleteExpense(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const { count } = await this.prisma.expense.deleteMany({ where: { id, pharmacyId: u.pharmacyId } });
    if (!count) throw new NotFoundException('Expense not found');
    await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'expense.deleted', entityType: 'Expense', entityId: id });
  }
}

@Module({ imports: [ProductsModule], controllers: [ReportsController], providers: [ReportsService], exports: [ReportsService] })
export class ReportsModule {}
