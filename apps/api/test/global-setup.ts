import { execSync } from 'child_process';

/** Applies migrations to the test DB. Non-destructive: every test creates its own pharmacy. */
export default function () {
  require('./setup-env');
  execSync('npx prisma migrate deploy', { cwd: `${__dirname}/..`, env: process.env, stdio: 'pipe' });
}
