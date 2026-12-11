// Tests run against a separate database (pharmaflow_test by default); global-setup applies migrations, each test makes its own tenant.
import { readFileSync } from 'fs';
import { join } from 'path';

function loadDotEnv() {
  try {
    for (const line of readFileSync(join(__dirname, '..', '.env'), 'utf8').split('\n')) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
    }
  } catch { /* CI provides env directly */ }
}
loadDotEnv();
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL!.replace(/\/(\w+)(\?|$)/, '/pharmaflow_test$2');
process.env.JWT_ACCESS_SECRET ??= 'test-secret-0123456789-0123456789-abcdef';
process.env.ANTHROPIC_API_KEY = '';
