/*
 * Creates a real pharmacy and its owner account (no demo data). Safe for production.
 *   OWNER_PASSWORD='<choose one>' npx ts-node prisma/create-owner.ts "<pharmacy name>" "<owner name>" <owner email>
 * The password is read from the environment so it never appears in shell history or process lists.
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createPharmacy } from '../src/common/pharmacy';

async function main() {
  const [pharmacyName, ownerName, email] = process.argv.slice(2);
  const password = process.env.OWNER_PASSWORD ?? '';
  if (!pharmacyName || !ownerName || !/^\S+@\S+\.\S+$/.test(email ?? '')) throw new Error('Usage: create-owner.ts "<pharmacy name>" "<owner name>" <owner email>');
  if (password.length < 8) throw new Error('Set OWNER_PASSWORD (at least 8 characters).');
  const prisma = new PrismaClient();
  try {
    if (await prisma.user.findUnique({ where: { email: email.toLowerCase() } })) throw new Error(`A user with email ${email} already exists.`);
    const { pharmacy, roles } = await prisma.$transaction(async (tx) => {
      const r = await createPharmacy(tx as unknown as PrismaClient, pharmacyName, null);
      await tx.user.create({ data: { pharmacyId: r.pharmacy.id, roleId: r.roles.OWNER, name: ownerName, email: email.toLowerCase(), passwordHash: await bcrypt.hash(password, 12) } });
      return r;
    }, { timeout: 30_000 });
    console.log(`Created pharmacy "${pharmacy.name}" (${pharmacy.id}) with owner ${email}. Roles: ${Object.keys(roles).join(', ')}.`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
