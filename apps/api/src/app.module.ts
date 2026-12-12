import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { ClientIpThrottlerGuard } from './common/client-ip';
import { DemoGuard, DemoModule } from './demo/demo.module';
import { AiModule } from './ai/ai.module';
import { AuditModule } from './audit/audit.service';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { CategoriesModule } from './categories/categories.module';
import { JwtAuthGuard, PermissionsGuard } from './common/guards';
import { config } from './config';
import { HealthController } from './health.controller';
import { InventoryModule } from './inventory/inventory.module';
import { PharmacyModule } from './pharmacy/pharmacy.module';
import { PrismaModule } from './prisma/prisma.service';
import { ProductsModule } from './products/products.module';
import { PurchasesModule } from './purchases/purchases.module';
import { ReportsModule } from './reports/reports.module';
import { ReturnsModule } from './returns/returns.module';
import { SalesModule } from './sales/sales.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { UsersModule } from './users/users.module';
import { WhatsAppModule } from './whatsapp/whatsapp.module';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    JwtModule.registerAsync({ global: true, useFactory: () => ({ secret: config().JWT_ACCESS_SECRET, signOptions: { expiresIn: config().JWT_ACCESS_TTL as any } }) }),
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: config().NODE_ENV === 'test' ? 10_000 : 300 }]),
    UsersModule, PharmacyModule, CategoriesModule, ProductsModule, InventoryModule, SuppliersModule,
    PurchasesModule, SalesModule, ReturnsModule, ReportsModule, AiModule, WhatsAppModule, DemoModule,
  ],
  controllers: [AuthController, HealthController],
  providers: [
    AuthService,
    // Order matters: rate limit, then authenticate, then authorize.
    { provide: APP_GUARD, useClass: ClientIpThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: DemoGuard },
  ],
})
export class AppModule {}
