/* Demo data for LOCAL DEVELOPMENT ONLY. Refuses to run in production. */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, ROLE_KEYS, RoleKey } from '@pharmaflow/shared';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { addDays, dateOnly, todayInTz } from '../src/common/dates';
import { loadAuthUser } from '../src/common/guards';
import { StockService } from '../src/inventory/stock.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PurchasesService } from '../src/purchases/purchases.module';
import { SalesService } from '../src/sales/sales.module';

export const DEMO_PASSWORD = 'Demo@12345';
const ROLE_NAMES: Record<RoleKey, string> = { OWNER: 'المالك', MANAGER: 'المدير', PHARMACIST: 'الصيدلي', CASHIER: 'الكاشير' };

/** Creates permissions, a pharmacy with the four system roles, and returns role ids. Used by seed and tests. */
export async function createPharmacy(prisma: PrismaClient, name: string, nameEn: string) {
  for (const key of PERMISSIONS) await prisma.permission.upsert({ where: { key }, update: {}, create: { key } });
  const perms = new Map((await prisma.permission.findMany()).map((p) => [p.key, p.id]));
  const pharmacy = await prisma.pharmacy.create({ data: { name, nameEn, phone: '0100000000', address: 'عنوان تجريبي', invoiceFooter: 'شكرًا لزيارتكم — بيانات تجريبية' } });
  const roles = {} as Record<RoleKey, string>;
  for (const key of ROLE_KEYS) {
    const role = await prisma.role.create({
      data: { pharmacyId: pharmacy.id, key, name: ROLE_NAMES[key], isSystem: true, permissions: { create: DEFAULT_ROLE_PERMISSIONS[key].map((p) => ({ permissionId: perms.get(p)! })) } },
    });
    roles[key] = role.id;
  }
  return { pharmacy, roles };
}

const CATEGORIES = [
  ['مسكنات', 'Analgesics'], ['مضادات حيوية', 'Antibiotics'], ['فيتامينات ومكملات', 'Vitamins & Supplements'],
  ['أمراض مزمنة', 'Chronic Care'], ['العناية بالبشرة', 'Skin Care'], ['أطفال', 'Baby Care'],
];
// [nameAr, nameEn, category idx, form, strength, cost, price, min]
const PRODUCTS: [string, string, number, string, string, number, number, number][] = [
  ['باراسيتامول 500 مجم', 'Paracetamol 500 mg', 0, 'أقراص', '500 mg', 18, 25, 30],
  ['إيبوبروفين 400 مجم', 'Ibuprofen 400 mg', 0, 'أقراص', '400 mg', 22, 32, 20],
  ['ديكلوفيناك جل', 'Diclofenac Gel', 0, 'جل', '1%', 30, 45, 10],
  ['أموكسيسيلين 500 مجم', 'Amoxicillin 500 mg', 1, 'كبسولات', '500 mg', 40, 58, 15],
  ['أزيثرومايسين 250 مجم', 'Azithromycin 250 mg', 1, 'أقراص', '250 mg', 55, 78, 10],
  ['سيفيكسيم 400 مجم', 'Cefixime 400 mg', 1, 'كبسولات', '400 mg', 60, 85, 8],
  ['فيتامين سي 1000 مجم', 'Vitamin C 1000 mg', 2, 'أقراص فوارة', '1000 mg', 35, 50, 20],
  ['فيتامين د3 5000', 'Vitamin D3 5000 IU', 2, 'كبسولات', '5000 IU', 70, 95, 12],
  ['زنك 50 مجم', 'Zinc 50 mg', 2, 'أقراص', '50 mg', 28, 40, 15],
  ['أوميجا 3', 'Omega 3', 2, 'كبسولات', '1000 mg', 90, 130, 10],
  ['ميتفورمين 500 مجم', 'Metformin 500 mg', 3, 'أقراص', '500 mg', 20, 29, 25],
  ['أملوديبين 5 مجم', 'Amlodipine 5 mg', 3, 'أقراص', '5 mg', 24, 34, 20],
  ['أتورفاستاتين 20 مجم', 'Atorvastatin 20 mg', 3, 'أقراص', '20 mg', 65, 92, 15],
  ['لوسارتان 50 مجم', 'Losartan 50 mg', 3, 'أقراص', '50 mg', 45, 64, 15],
  ['كريم مرطب', 'Moisturizing Cream', 4, 'كريم', '50 g', 55, 85, 8],
  ['واقي شمس SPF50', 'Sunscreen SPF50', 4, 'كريم', '50 ml', 120, 175, 6],
  ['شامبو أطفال', 'Baby Shampoo', 5, 'سائل', '200 ml', 45, 65, 10],
  ['كريم الحفاض', 'Diaper Rash Cream', 5, 'كريم', '100 g', 38, 55, 10],
  ['محلول معالجة الجفاف', 'Oral Rehydration Salts', 5, 'أكياس', '10 sachets', 15, 22, 20],
  ['شراب باراسيتامول للأطفال', 'Paracetamol Syrup Kids', 5, 'شراب', '120 mg/5 ml', 16, 24, 15],
];

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo data in production.');
    process.exit(1);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const prisma = app.get(PrismaService);
  if (await prisma.user.findUnique({ where: { email: 'owner@demo.pharmaflow.local' } })) {
    console.log('Demo data already present. Run "npx prisma migrate reset" to start over.');
    await app.close();
    return;
  }

  const { pharmacy, roles } = await createPharmacy(prisma, 'صيدلية النور (تجريبية)', 'Al Noor Pharmacy (Demo)');
  const hash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const users: Record<string, string> = {};
  for (const [key, email, name] of [['OWNER', 'owner', 'أحمد المالك'], ['MANAGER', 'manager', 'منى المديرة'], ['PHARMACIST', 'pharmacist', 'د. سارة الصيدلانية'], ['CASHIER', 'cashier', 'كريم الكاشير']] as const) {
    users[key] = (await prisma.user.create({ data: { pharmacyId: pharmacy.id, roleId: roles[key], name, email: `${email}@demo.pharmaflow.local`, passwordHash: hash } })).id;
  }
  const owner = (await loadAuthUser(prisma, users.OWNER))!;
  const cashier = (await loadAuthUser(prisma, users.CASHIER))!;

  const cats: import("@prisma/client").Category[] = [];
  for (const [nameAr, nameEn] of CATEGORIES) cats.push(await prisma.category.create({ data: { pharmacyId: pharmacy.id, nameAr, nameEn } }));
  const products: import("@prisma/client").Product[] = [];
  for (const [i, p] of PRODUCTS.entries()) {
    products.push(await prisma.product.create({
      data: {
        pharmacyId: pharmacy.id, nameAr: p[0], nameEn: p[1], categoryId: cats[p[2]].id, dosageForm: p[3], strength: p[4],
        purchasePrice: p[5], sellingPrice: p[6], minStockLevel: p[7], sku: `DEMO-${String(i + 1).padStart(4, '0')}`,
        barcode: `62200000${String(i + 1).padStart(5, '0')}`, manufacturer: 'شركة أدوية تجريبية', packSize: '1 علبة', unit: 'box',
        description: 'منتج تجريبي لأغراض العرض فقط.',
      },
    }));
  }
  const suppliers: import("@prisma/client").Supplier[] = [];
  for (const [name, phone] of [['شركة التوزيع الأولى (تجريبي)', '0111111111'], ['مخازن الشفاء (تجريبي)', '0122222222'], ['الدلتا للأدوية (تجريبي)', '0133333333']]) {
    suppliers.push(await prisma.supplier.create({ data: { pharmacyId: pharmacy.id, name, phone, address: 'القاهرة' } }));
  }

  const today = todayInTz(pharmacy.timezone);
  const purchases = app.get(PurchasesService);
  // Two confirmed purchases with batches expiring at different dates (FEFO demo).
  for (const [s, offsetFar, offsetNear] of [[0, 400, 25], [1, 540, 75], [2, 300, 55]] as const) {
    const items = products.filter((_, i) => i % 3 === s).flatMap((p, i) => [
      { productId: p.id, batchNumber: `B${s}${i}A`, expiryDate: addDays(today, offsetNear + i * 3), quantity: 20 + i * 2, unitCost: Number(p.purchasePrice) },
      { productId: p.id, batchNumber: `B${s}${i}B`, expiryDate: addDays(today, offsetFar), quantity: 40, unitCost: Number(p.purchasePrice) },
    ]);
    const draft = await purchases.create(owner, { supplierId: suppliers[s].id, invoiceRef: `INV-DEMO-${s + 1}`, items, paidAmount: 500 });
    await purchases.confirm(owner, draft.id);
    await prisma.purchase.update({ where: { id: draft.id }, data: { purchaseDate: new Date(Date.now() - (45 - s * 5) * 86400_000) } });
  }
  // A draft purchase that has not touched stock.
  await purchases.create(owner, { supplierId: suppliers[0].id, invoiceRef: 'INV-DEMO-DRAFT', items: [{ productId: products[0].id, batchNumber: 'DRAFT1', expiryDate: addDays(today, 365), quantity: 50, unitCost: 18 }] });

  // Expired stock for the expiration screen (received long ago; inserted via StockService so it is audited).
  const stock = app.get(StockService);
  await prisma.$transaction(async (tx) => {
    for (const [idx, days] of [[0, -10], [6, -3], [14, -40]] as const) {
      await stock.receive(tx, { pharmacyId: pharmacy.id, productId: products[idx].id, supplierId: suppliers[1].id, batchNumber: `OLD-${idx}`, expiryDate: dateOnly(addDays(today, days)), quantity: 6, unitCost: products[idx].purchasePrice }, { userId: owner.id, referenceType: 'OPENING_BALANCE', reason: 'Opening balance (demo)' });
    }
  });

  // Sales spread across the last 30 days.
  const sales = app.get(SalesService);
  let rnd = 7;
  const rand = (n: number) => (rnd = (rnd * 9301 + 49297) % 233280) % n;
  for (let d = 29; d >= 0; d--) {
    for (let k = 0; k < 2 + rand(4); k++) {
      const lines = Array.from({ length: 1 + rand(3) }, () => ({ productId: products[rand(products.length)].id, quantity: 1 + rand(2) }));
      try {
        const sale = await sales.create(k % 2 ? cashier : owner, { items: lines, paymentMethod: (['CASH', 'CARD', 'CASH', 'OTHER'] as const)[rand(4)] });
        const at = new Date(Date.now() - d * 86400_000 - rand(8) * 3600_000);
        await prisma.sale.update({ where: { id: sale.id }, data: { createdAt: at } });
        await prisma.stockMovement.updateMany({ where: { referenceId: sale.id }, data: { createdAt: at } });
      } catch { /* a product ran out: skip */ }
    }
  }
  await prisma.expense.createMany({ data: [
    { pharmacyId: pharmacy.id, category: 'إيجار', amount: 6000, date: dateOnly(addDays(today, -20)), createdById: owner.id },
    { pharmacyId: pharmacy.id, category: 'كهرباء', amount: 850, date: dateOnly(addDays(today, -10)), createdById: owner.id },
  ] });

  console.log(`Seeded demo pharmacy. Login: owner|manager|pharmacist|cashier@demo.pharmaflow.local / ${DEMO_PASSWORD}`);
  await app.close();
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
