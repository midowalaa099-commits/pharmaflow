import 'reflect-metadata';
// Vercel's NestJS preset picks the entrypoint that imports @nestjs/core directly.
import '@nestjs/core';
import { createApp } from './bootstrap';
import { config } from './config';

async function main() {
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(config().PORT);
  console.log(`PharmaFlow API on http://localhost:${config().PORT}/api (docs: /api/docs)`);
}
main();
