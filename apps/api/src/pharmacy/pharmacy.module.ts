import { Body, Controller, Get, Module, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';

class UpdatePharmacyDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) nameEn?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(250) address?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^[A-Z]{3}$/) currency?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) timezone?: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) maxDiscountPercent?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) invoiceFooter?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) whatsappPhoneNumberId?: string;
}

const select = { id: true, name: true, nameEn: true, phone: true, address: true, currency: true, timezone: true, maxDiscountPercent: true, invoiceFooter: true, whatsappPhoneNumberId: true };

@ApiTags('settings')
@ApiBearerAuth()
@Controller('pharmacy')
class PharmacyController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  @Get()
  get(@CurrentUser() u: AuthUser) {
    return this.prisma.pharmacy.findUniqueOrThrow({ where: { id: u.pharmacyId }, select });
  }

  @Patch() @RequirePermissions('settings.manage')
  async update(@CurrentUser() u: AuthUser, @Body() dto: UpdatePharmacyDto) {
    if (dto.timezone) {
      try { new Intl.DateTimeFormat('en', { timeZone: dto.timezone }); } catch { dto.timezone = undefined; }
    }
    const p = await this.prisma.pharmacy.update({ where: { id: u.pharmacyId }, data: { ...dto, whatsappPhoneNumberId: dto.whatsappPhoneNumberId || undefined }, select });
    await this.audit.log({ pharmacyId: u.pharmacyId, userId: u.id, action: 'settings.updated', entityType: 'Pharmacy', entityId: u.pharmacyId, metadata: { fields: Object.keys(dto) } });
    return p;
  }

  @Get('audit-logs') @RequirePermissions('audit.view')
  auditLogs(@CurrentUser() u: AuthUser) {
    return this.prisma.auditLog.findMany({ where: { pharmacyId: u.pharmacyId }, orderBy: { createdAt: 'desc' }, take: 100 });
  }
}

@Module({ controllers: [PharmacyController] })
export class PharmacyModule {}
