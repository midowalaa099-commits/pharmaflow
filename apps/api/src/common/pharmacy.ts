import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, ROLE_KEYS, RoleKey } from '@pharmaflow/shared';
import { PrismaClient } from '@prisma/client';

const ROLE_NAMES: Record<RoleKey, string> = { OWNER: 'المالك', MANAGER: 'المدير', PHARMACIST: 'الصيدلي', CASHIER: 'الكاشير' };

/** Creates the permission catalogue (idempotent), a pharmacy and its four system roles. Used by seed, create-owner and tests. */
export async function createPharmacy(prisma: PrismaClient, name: string, nameEn: string | null, details: { phone?: string; address?: string; invoiceFooter?: string } = {}) {
  for (const key of PERMISSIONS) await prisma.permission.upsert({ where: { key }, update: {}, create: { key } });
  const perms = new Map((await prisma.permission.findMany()).map((p) => [p.key, p.id]));
  const pharmacy = await prisma.pharmacy.create({ data: { name, nameEn, ...details } });
  const roles = {} as Record<RoleKey, string>;
  for (const key of ROLE_KEYS) {
    const role = await prisma.role.create({
      data: { pharmacyId: pharmacy.id, key, name: ROLE_NAMES[key], isSystem: true, permissions: { create: DEFAULT_ROLE_PERMISSIONS[key].map((p) => ({ permissionId: perms.get(p)! })) } },
    });
    roles[key] = role.id;
  }
  return { pharmacy, roles };
}
