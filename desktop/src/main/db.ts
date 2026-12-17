import Database from 'better-sqlite3';

export type DB = Database.Database;

// Each entry upgrades the file by one version. Never edit an entry that has shipped: add a new one.
const MIGRATIONS = [
  `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE drafts (key TEXT PRIMARY KEY, json TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, password TEXT NOT NULL, role TEXT NOT NULL,
  perms TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, name_ar TEXT, ingredient TEXT, category TEXT, shelf TEXT,
  strips INTEGER NOT NULL CHECK (strips >= 1), pills INTEGER NOT NULL CHECK (pills >= 1),
  box_price INTEGER NOT NULL CHECK (box_price >= 0), min_boxes INTEGER NOT NULL DEFAULT 0 CHECK (min_boxes >= 0),
  controlled INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, search TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX products_name ON products (archived, name COLLATE NOCASE);
CREATE INDEX products_ingredient ON products (ingredient COLLATE NOCASE);
CREATE TABLE barcodes (code TEXT PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products) WITHOUT ROWID;
CREATE INDEX barcodes_product ON barcodes (product_id);

-- kind 'customer': a positive balance is money the customer owes us. kind 'supplier': money we owe the supplier.
CREATE TABLE parties (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('customer','supplier')), name TEXT NOT NULL,
  phone TEXT, address TEXT, note TEXT, credit_limit INTEGER, archived INTEGER NOT NULL DEFAULT 0, search TEXT NOT NULL
);
CREATE TABLE ledger (
  id INTEGER PRIMARY KEY, party_id INTEGER NOT NULL REFERENCES parties, at TEXT NOT NULL, type TEXT NOT NULL,
  amount INTEGER NOT NULL, ref_id INTEGER, note TEXT, user_id INTEGER NOT NULL REFERENCES users
);
CREATE INDEX ledger_party ON ledger (party_id);

-- qty is in base units. box_cost is a rate (bonus boxes make it fractional), every stored cost amount is whole piasters.
CREATE TABLE batches (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products, expiry TEXT, lot TEXT,
  qty INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0), box_cost REAL NOT NULL CHECK (box_cost >= 0),
  box_price INTEGER NOT NULL CHECK (box_price >= 0), supplier_id INTEGER REFERENCES parties, created_at TEXT NOT NULL
);
CREATE INDEX batches_product ON batches (product_id, expiry);
CREATE INDEX batches_stock ON batches (expiry) WHERE qty > 0;
CREATE TABLE movements (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, product_id INTEGER NOT NULL REFERENCES products, batch_id INTEGER NOT NULL REFERENCES batches,
  type TEXT NOT NULL, qty INTEGER NOT NULL, balance INTEGER NOT NULL, cost INTEGER NOT NULL, ref_id INTEGER, note TEXT,
  user_id INTEGER NOT NULL REFERENCES users
);
CREATE INDEX movements_product ON movements (product_id, id);
CREATE INDEX movements_batch ON movements (batch_id);
CREATE INDEX movements_at ON movements (at);

CREATE TABLE shifts (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users, opened_at TEXT NOT NULL, opening INTEGER NOT NULL,
  closed_at TEXT, closed_by INTEGER REFERENCES users, expected INTEGER, counted INTEGER, note TEXT
);
CREATE UNIQUE INDEX one_open_shift ON shifts ((closed_at IS NULL)) WHERE closed_at IS NULL;
CREATE TABLE cash (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, account TEXT NOT NULL CHECK (account IN ('drawer','safe','bank')),
  type TEXT NOT NULL, amount INTEGER NOT NULL, category TEXT, ref_id INTEGER, note TEXT,
  shift_id INTEGER REFERENCES shifts, user_id INTEGER NOT NULL REFERENCES users
);
CREATE INDEX cash_at ON cash (at);
CREATE INDEX cash_account ON cash (account);

-- total = subtotal - discount + delivery_fee. due is what a delivery order still has to collect.
CREATE TABLE sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, at TEXT NOT NULL,
  shift_id INTEGER NOT NULL REFERENCES shifts, user_id INTEGER NOT NULL REFERENCES users, customer_id INTEGER REFERENCES parties,
  subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, delivery_fee INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, cost INTEGER NOT NULL,
  paid_cash INTEGER NOT NULL DEFAULT 0, paid_bank INTEGER NOT NULL DEFAULT 0, credit INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL DEFAULT 0 CHECK (due >= 0), refunded INTEGER NOT NULL DEFAULT 0, tendered INTEGER, note TEXT,
  delivery TEXT CHECK (delivery IN ('out','done','returned')), to_name TEXT, to_phone TEXT, to_address TEXT, driver TEXT, collected_at TEXT,
  patient TEXT, doctor TEXT,
  CHECK (discount >= 0 AND discount <= subtotal)
);
CREATE INDEX sales_at ON sales (at);
CREATE INDEX sales_customer ON sales (customer_id);
CREATE INDEX sales_delivery ON sales (delivery) WHERE delivery = 'out';
-- One cart line can take from several batches: those rows share the same line number.
CREATE TABLE sale_items (
  id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales, line INTEGER NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products, batch_id INTEGER NOT NULL REFERENCES batches, name TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('box','strip','pill')), unit_size INTEGER NOT NULL, strips INTEGER NOT NULL, pills INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0), gross INTEGER NOT NULL, net INTEGER NOT NULL, cost INTEGER NOT NULL,
  returned INTEGER NOT NULL DEFAULT 0, CHECK (returned >= 0 AND returned <= qty)
);
CREATE INDEX sale_items_sale ON sale_items (sale_id);
CREATE INDEX sale_items_product ON sale_items (product_id);
CREATE TABLE returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER NOT NULL REFERENCES sales, at TEXT NOT NULL, refund INTEGER NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash','bank','credit','due')), reason TEXT, user_id INTEGER NOT NULL REFERENCES users
);
CREATE INDEX returns_at ON returns (at);
CREATE INDEX returns_sale ON returns (sale_id);
CREATE TABLE return_items (
  id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES returns, sale_item_id INTEGER NOT NULL REFERENCES sale_items,
  qty INTEGER NOT NULL CHECK (qty > 0), refund INTEGER NOT NULL, cost INTEGER NOT NULL, restocked INTEGER NOT NULL
);
CREATE INDEX return_items_return ON return_items (return_id);

CREATE TABLE purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, at TEXT NOT NULL, date TEXT NOT NULL, supplier_id INTEGER REFERENCES parties,
  invoice_no TEXT, subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, extra INTEGER NOT NULL, total INTEGER NOT NULL CHECK (total >= 0),
  paid INTEGER NOT NULL, account TEXT, cancelled_at TEXT, user_id INTEGER NOT NULL REFERENCES users
);
CREATE INDEX purchases_at ON purchases (at);
CREATE TABLE purchase_items (
  id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases, product_id INTEGER NOT NULL REFERENCES products,
  batch_id INTEGER NOT NULL REFERENCES batches, boxes INTEGER NOT NULL, bonus INTEGER NOT NULL, box_price INTEGER NOT NULL,
  total INTEGER NOT NULL
);
CREATE INDEX purchase_items_purchase ON purchase_items (purchase_id);
CREATE TABLE supplier_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, at TEXT NOT NULL, supplier_id INTEGER NOT NULL REFERENCES parties,
  amount INTEGER NOT NULL, cost INTEGER NOT NULL, account TEXT, note TEXT, user_id INTEGER NOT NULL REFERENCES users
);
CREATE TABLE shortages (
  id INTEGER PRIMARY KEY, product_id INTEGER UNIQUE REFERENCES products, name TEXT, note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','ordered')), at TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users
);
CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, user_id INTEGER REFERENCES users, action TEXT NOT NULL, detail TEXT);
`,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function openDb(file: string, beforeMigrate?: (db: DB, from: number) => void): DB {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL'); // survive a power cut right after a sale
  db.pragma('foreign_keys = ON');
  const from = db.pragma('user_version', { simple: true }) as number;
  if (from > SCHEMA_VERSION) {
    db.close();
    throw new Error('NEWER_DATABASE');
  }
  if (from > 0 && from < SCHEMA_VERSION) beforeMigrate?.(db, from);
  for (let v = from; v < SCHEMA_VERSION; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  return db;
}
