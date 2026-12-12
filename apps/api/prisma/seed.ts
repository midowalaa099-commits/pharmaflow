/* Demo data for LOCAL DEVELOPMENT. The public demo site (DEMO_MODE) is reset by the API instead. */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '@pharmaflow/shared';
import { AppModule } from '../src/app.module';
import { seedDemo } from '../src/demo/demo-seed';
import { PrismaService } from '../src/prisma/prisma.service';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo data in production.');
    process.exit(1);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  if (await app.get(PrismaService).user.findUnique({ where: { email: DEMO_ACCOUNTS[0].email } })) {
    console.log('Demo data already present. Run "npx prisma migrate reset" to start over.');
  } else {
    await seedDemo((t) => app.get(t));
    console.log(`Seeded demo pharmacy. Login: ${DEMO_ACCOUNTS.map((a) => a.email).join(', ')} / ${DEMO_PASSWORD}`);
  }
  await app.close();
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
