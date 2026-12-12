// Shared constants used by both the API and the web app.
// The API is the source of truth for authorization; the web app uses these only to hide UI.

export const PERMISSIONS = [
  'dashboard.view',
  'products.view',
  'products.manage',
  'categories.manage',
  'inventory.view',
  'inventory.adjust',
  'inventory.writeoff',
  'suppliers.view',
  'suppliers.manage',
  'purchases.view',
  'purchases.manage',
  'purchases.confirm',
  'sales.create',
  'sales.view',
  'sales.viewAll',
  'sales.discount',
  'returns.create',
  'returns.view',
  'reports.view',
  'reports.financial',
  'expenses.manage',
  'ai.use',
  'employees.view',
  'employees.manage',
  'settings.manage',
  'audit.view',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_KEYS = ['OWNER', 'MANAGER', 'PHARMACIST', 'CASHIER'] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

const ALL = [...PERMISSIONS];

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleKey, Permission[]> = {
  OWNER: ALL,
  MANAGER: ALL.filter((p) => p !== 'settings.manage'),
  PHARMACIST: [
    'dashboard.view',
    'products.view',
    'products.manage',
    'categories.manage',
    'inventory.view',
    'inventory.adjust',
    'suppliers.view',
    'purchases.view',
    'sales.create',
    'sales.view',
    'sales.viewAll',
    'sales.discount',
    'returns.create',
    'returns.view',
    'reports.view',
    'ai.use',
  ],
  CASHIER: ['dashboard.view', 'products.view', 'inventory.view', 'sales.create', 'sales.view', 'returns.view'],
};

export const PAYMENT_METHODS = ['CASH', 'CARD', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const STOCK_MOVEMENT_TYPES = [
  'PURCHASE',
  'SALE',
  'RETURN',
  'ADJUSTMENT',
  'WRITE_OFF',
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

/** Days ahead of expiry used by alerts and the expiration screen. */
export const EXPIRY_WINDOWS = [30, 60, 90] as const;

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Public demo login (DEMO_MODE only). The demo data is reset nightly. */
export const DEMO_PASSWORD = 'Demo@12345';
export const DEMO_ACCOUNTS: { role: RoleKey; email: string }[] = [
  { role: 'OWNER', email: 'owner@demo.pharmaflow.local' },
  { role: 'MANAGER', email: 'manager@demo.pharmaflow.local' },
  { role: 'PHARMACIST', email: 'pharmacist@demo.pharmaflow.local' },
  { role: 'CASHIER', email: 'cashier@demo.pharmaflow.local' },
];
