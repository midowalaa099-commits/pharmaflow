import { Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags, PartialType } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';

class CategoryDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(100) nameAr: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) nameEn?: string;
}
class UpdateCategoryDto extends PartialType(CategoryDto) {}

@Injectable()
class CategoriesService {
  constructor(private prisma: PrismaService) {}
  private async own(u: AuthUser, id: string) {
    if (!(await this.prisma.category.findFirst({ where: { id, pharmacyId: u.pharmacyId } }))) throw new NotFoundException('Category not found');
  }
  list(u: AuthUser) {
    return this.prisma.category.findMany({ where: { pharmacyId: u.pharmacyId }, include: { _count: { select: { products: true } } }, orderBy: { nameAr: 'asc' } });
  }
  create(u: AuthUser, dto: CategoryDto) {
    return this.prisma.category.create({ data: { ...dto, pharmacyId: u.pharmacyId } });
  }
  async update(u: AuthUser, id: string, dto: UpdateCategoryDto) {
    await this.own(u, id);
    return this.prisma.category.update({ where: { id }, data: dto });
  }
  async remove(u: AuthUser, id: string) {
    await this.own(u, id);
    await this.prisma.category.delete({ where: { id } }); // products keep existing with categoryId = null
  }
}

@ApiTags('categories')
@ApiBearerAuth()
@Controller('categories')
class CategoriesController {
  constructor(private s: CategoriesService) {}
  @Get() @RequirePermissions('products.view') list(@CurrentUser() u: AuthUser) { return this.s.list(u); }
  @Post() @RequirePermissions('categories.manage') create(@CurrentUser() u: AuthUser, @Body() dto: CategoryDto) { return this.s.create(u, dto); }
  @Patch(':id') @RequirePermissions('categories.manage') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCategoryDto) { return this.s.update(u, id, dto); }
  @Delete(':id') @HttpCode(204) @RequirePermissions('categories.manage') remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.remove(u, id); }
}

@Module({ controllers: [CategoriesController], providers: [CategoriesService] })
export class CategoriesModule {}
