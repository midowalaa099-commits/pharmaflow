import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags, PartialType } from '@nestjs/swagger';
import { PERMISSIONS, Permission } from '@pharmaflow/shared';
import { ArrayUnique, IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { hashPassword } from '../auth/auth.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { DemoLocked } from '../demo/demo.module';
import { PrismaService } from '../prisma/prisma.service';

class CreateUserDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(100) name: string;
  @ApiProperty() @IsEmail() email: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @ApiProperty() @IsString() @MinLength(8) @MaxLength(128) password: string;
  @ApiProperty() @IsUUID() roleId: string;
}
class UpdateUserDto extends PartialType(CreateUserDto) {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
class SetPermissionsDto {
  @ApiProperty({ type: [String] }) @IsArray() @ArrayUnique() @IsIn(PERMISSIONS as unknown as string[], { each: true }) permissions: Permission[];
}

const userSelect = { id: true, name: true, email: true, phone: true, isActive: true, lastLoginAt: true, createdAt: true, role: { select: { id: true, key: true, name: true } } };

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  list(actor: AuthUser) {
    return this.prisma.user.findMany({ where: { pharmacyId: actor.pharmacyId }, select: userSelect, orderBy: { createdAt: 'asc' } });
  }

  private async assertRole(actor: AuthUser, roleId: string) {
    const role = await this.prisma.role.findFirst({ where: { id: roleId, pharmacyId: actor.pharmacyId } });
    if (!role) throw new BadRequestException('Role not found');
    if (role.key === 'OWNER' && actor.roleKey !== 'OWNER') throw new ForbiddenException('Only the owner can assign the owner role');
    return role;
  }

  async create(actor: AuthUser, dto: CreateUserDto) {
    await this.assertRole(actor, dto.roleId);
    const user = await this.prisma.user.create({
      data: { pharmacyId: actor.pharmacyId, name: dto.name, email: dto.email.toLowerCase().trim(), phone: dto.phone, roleId: dto.roleId, passwordHash: await hashPassword(dto.password) },
      select: userSelect,
    });
    await this.audit.log({ pharmacyId: actor.pharmacyId, userId: actor.id, action: 'user.created', entityType: 'User', entityId: user.id, metadata: { role: user.role.key } });
    return user;
  }

  async update(actor: AuthUser, id: string, dto: UpdateUserDto) {
    const target = await this.prisma.user.findFirst({ where: { id, pharmacyId: actor.pharmacyId }, include: { role: true } });
    if (!target) throw new NotFoundException('User not found');
    if (target.role.key === 'OWNER' && actor.roleKey !== 'OWNER') throw new ForbiddenException('Only the owner can modify the owner account');
    if (id === actor.id && (dto.isActive === false || (dto.roleId && dto.roleId !== target.roleId))) throw new BadRequestException('You cannot deactivate yourself or change your own role');
    if (dto.roleId) await this.assertRole(actor, dto.roleId);
    const { password, email, ...rest } = dto;
    const user = await this.prisma.user.update({
      where: { id },
      data: { ...rest, ...(email && { email: email.toLowerCase().trim() }), ...(password && { passwordHash: await hashPassword(password) }) },
      select: userSelect,
    });
    if (dto.isActive === false || password) await this.prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log({ pharmacyId: actor.pharmacyId, userId: actor.id, action: 'user.updated', entityType: 'User', entityId: id, metadata: { fields: Object.keys(dto).filter((k) => k !== 'password'), passwordReset: !!password } });
    return user;
  }

  roles(actor: AuthUser) {
    return this.prisma.role
      .findMany({ where: { pharmacyId: actor.pharmacyId }, include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } }, orderBy: { createdAt: 'asc' } })
      .then((roles) => roles.map((r) => ({ id: r.id, key: r.key, name: r.name, isSystem: r.isSystem, userCount: r._count.users, permissions: r.permissions.map((p) => p.permission.key) })));
  }

  async setPermissions(actor: AuthUser, roleId: string, perms: Permission[]) {
    const role = await this.prisma.role.findFirst({ where: { id: roleId, pharmacyId: actor.pharmacyId } });
    if (!role) throw new NotFoundException('Role not found');
    if (role.key === 'OWNER') throw new BadRequestException('The owner role always has full access');
    // Prevent privilege escalation: you can only grant permissions you hold yourself.
    const notHeld = perms.filter((p) => !actor.permissions.includes(p));
    if (notHeld.length) throw new ForbiddenException(`You cannot grant permissions you do not have: ${notHeld.join(', ')}`);
    const rows = await this.prisma.permission.findMany({ where: { key: { in: perms } } });
    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId } }),
      this.prisma.rolePermission.createMany({ data: rows.map((p) => ({ roleId, permissionId: p.id })) }),
    ]);
    await this.audit.log({ pharmacyId: actor.pharmacyId, userId: actor.id, action: 'role.permissions_updated', entityType: 'Role', entityId: roleId, metadata: { permissions: perms } });
    return (await this.roles(actor)).find((r) => r.id === roleId);
  }
}

@ApiTags('employees')
@ApiBearerAuth()
@Controller()
class UsersController {
  constructor(private users: UsersService) {}

  @Get('users') @RequirePermissions('employees.view')
  list(@CurrentUser() u: AuthUser) { return this.users.list(u); }

  @Post('users') @RequirePermissions('employees.manage') @DemoLocked()
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateUserDto) { return this.users.create(u, dto); }

  @Patch('users/:id') @RequirePermissions('employees.manage') @DemoLocked()
  update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto) { return this.users.update(u, id, dto); }

  @Get('roles') @RequirePermissions('employees.view')
  roles(@CurrentUser() u: AuthUser) { return this.users.roles(u); }

  @Put('roles/:id/permissions') @RequirePermissions('employees.manage') @DemoLocked()
  setPermissions(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetPermissionsDto) { return this.users.setPermissions(u, id, dto.permissions); }

  @Get('permissions') @RequirePermissions('employees.view')
  permissions() { return PERMISSIONS; }
}

@Module({ controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
