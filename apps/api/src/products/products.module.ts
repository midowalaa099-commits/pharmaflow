import { BadRequestException, Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { sendCsv } from '../common/csv';
import { ProductDto, ProductQuery, UpdateProductDto } from './products.dto';
import { CSV_COLUMNS, ProductsService } from './products.service';

@ApiTags('products')
@ApiBearerAuth()
@Controller('products')
class ProductsController {
  constructor(private s: ProductsService) {}

  @Get() @RequirePermissions('products.view')
  list(@CurrentUser() u: AuthUser, @Query() q: ProductQuery) { return this.s.list(u, q); }

  @Get('export') @RequirePermissions('products.view')
  async export(@CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) {
    return sendCsv(res, 'products.csv', await this.s.exportRows(u), CSV_COLUMNS);
  }

  @Post('import') @RequirePermissions('products.manage')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  import(@CurrentUser() u: AuthUser, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('file is required');
    return this.s.importCsv(u, file.buffer.toString('utf8'));
  }

  @Get(':id') @RequirePermissions('products.view')
  get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.get(u, id); }

  @Post() @RequirePermissions('products.manage')
  create(@CurrentUser() u: AuthUser, @Body() dto: ProductDto) { return this.s.create(u, dto); }

  @Patch(':id') @RequirePermissions('products.manage')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProductDto) { return this.s.update(u, id, dto); }

  @Post(':id/archive') @RequirePermissions('products.manage')
  archive(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.setArchived(u, id, true); }

  @Post(':id/restore') @RequirePermissions('products.manage')
  restore(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.setArchived(u, id, false); }
}

@Module({ controllers: [ProductsController], providers: [ProductsService], exports: [ProductsService] })
export class ProductsModule {}
