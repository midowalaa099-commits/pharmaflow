import { canonicalCode, internalBarcode, parseScan } from '../shared/gs1';
import { normalize, unitsPerBox } from '../shared/units';
import { addDays, type Batch, type Core, date, day, fail, int, opt, type Product, str } from './core';

export interface ProductRow extends Product { stock: number; next_expiry: string | null; barcode: string | null }
export interface BatchRow extends Batch { product: string; name_ar: string | null; strips: number; pills: number; shelf: string | null; supplier: string | null }

export interface ProductInput {
  id?: number; name: string; nameAr?: string; ingredient?: string; category?: string; shelf?: string;
  strips: number; pills: number; boxPrice: number; minBoxes: number; controlled: boolean; barcodes: string[];
}
export interface OpeningInput { productId: number; qty: number; expiry: string | null; lot?: string; boxCost: number }

const ROW = `SELECT p.*, (SELECT code FROM barcodes WHERE product_id = p.id LIMIT 1) barcode,
  (SELECT COALESCE(SUM(qty), 0) FROM batches WHERE product_id = p.id AND qty > 0 AND (expiry IS NULL OR expiry >= @today)) stock,
  (SELECT MIN(expiry) FROM batches WHERE product_id = p.id AND qty > 0 AND expiry >= @today) next_expiry
  FROM products p`;

export const addDaysText = (x: Core, n: number) => day(addDays(x.clock(), n));

/** Every word must appear somewhere in the searchable text. */
export function like(q: string, column: string) {
  const words = normalize(q).split(' ').filter(Boolean).slice(0, 6);
  return {
    sql: words.map(() => ` AND ${column} LIKE ? ESCAPE '\\'`).join(''),
    args: words.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`),
  };
}

export const catalog = (x: Core) => {
  const product = (id: unknown) => x.get<Product>('SELECT * FROM products WHERE id = ?', id) ?? fail('الصنف غير موجود');
  const row = (id: number) => x.db.prepare(`${ROW} WHERE p.id = @id`).get({ id, today: x.today() }) as ProductRow;
  const withCost = <T extends { box_cost: number }>(rows: T[]) =>
    x.can('purchases') || x.can('reports') ? rows : rows.map((r) => ({ ...r, box_cost: 0 }));

  function saveBarcodes(id: number, codes: string[]) {
    const wanted = [...new Set(codes.map((c) => canonicalCode(str(c, 'الباركود', 60))))];
    for (const code of wanted) {
      const owner = x.get<{ id: number; name: string }>('SELECT p.id, p.name FROM barcodes b JOIN products p ON p.id = b.product_id WHERE b.code = ?', code);
      if (owner && owner.id !== id) fail(`الباركود ${code} مسجل على صنف آخر: ${owner.name}`);
    }
    x.run('DELETE FROM barcodes WHERE product_id = ?', id);
    for (const code of wanted) x.insert('barcodes', { code, product_id: id });
  }

  /** Correcting "3 strips" to "2 strips" keeps the number of boxes, but only while nothing has been sold. */
  function changePack(old: Product, strips: number, pills: number) {
    const from = unitsPerBox(old);
    const to = strips * pills;
    if (old.strips === strips && old.pills === pills) return;
    if (x.get('SELECT 1 FROM sale_items WHERE product_id = ?', old.id)) {
      fail('تم بيع هذا الصنف من قبل، فلا يمكن تغيير عدد الشرائط أو الأقراص. أوقف الصنف وأضفه من جديد بالتعبئة الصحيحة');
    }
    if (x.get('SELECT 1 FROM movements WHERE product_id = ? AND (qty * ?) % ? <> 0', old.id, to, from)) {
      fail('الكمية المسجلة بها أجزاء من علبة ولا يمكن تحويلها للتعبئة الجديدة. عدّل الكمية لعلب كاملة أولًا');
    }
    x.run('UPDATE movements SET qty = qty * ? / ?, balance = balance * ? / ? WHERE product_id = ?', to, from, to, from, old.id);
    x.run('UPDATE batches SET qty = qty * ? / ? WHERE product_id = ?', to, from, old.id);
  }

  return {
    'products.search': (i: { q?: string; limit?: number; archived?: boolean; sort?: 'name' | 'stock' }): ProductRow[] => {
      const m = like(i.q ?? '', 'p.search');
      const args = Object.fromEntries(m.args.map((a, n) => [`w${n}`, a]));
      const sql = m.args.map((_, n) => ` AND p.search LIKE @w${n} ESCAPE '\\'`).join('');
      const first = `${normalize(i.q ?? '').replace(/[\\%_]/g, '\\$&')}%`;
      return x.db.prepare(
        `${ROW} WHERE p.archived = @archived ${sql} ORDER BY (p.search LIKE @first ESCAPE '\\') DESC, p.name COLLATE NOCASE LIMIT @limit`,
      ).all({ ...args, first, today: x.today(), archived: i.archived ? 1 : 0, limit: int(i.limit ?? 50, 'limit', 1, 5000) }) as ProductRow[];
    },

    'products.scan': (i: { raw: string }) => {
      const scan = parseScan(str(i.raw, 'الباركود', 200));
      const hit = x.get<{ product_id: number }>('SELECT product_id FROM barcodes WHERE code = ?', scan.code);
      return { scan, product: hit ? row(hit.product_id) : null };
    },

    'products.get': (i: { id: number }) => {
      const p = product(i.id);
      return {
        product: row(p.id),
        barcodes: x.all<{ code: string }>('SELECT code FROM barcodes WHERE product_id = ? ORDER BY code', p.id).map((b) => b.code),
        batches: withCost(x.all<Batch>('SELECT * FROM batches WHERE product_id = ? AND qty > 0 ORDER BY expiry IS NULL, expiry, id', p.id)),
        lastCost: x.can('purchases') || x.can('products')
          ? x.get<{ c: number }>('SELECT box_cost c FROM batches WHERE product_id = ? ORDER BY id DESC LIMIT 1', p.id)?.c ?? null : null,
        sold: !!x.get('SELECT 1 FROM sale_items WHERE product_id = ?', p.id),
      };
    },

    'products.batches': (i: { id: number }) =>
      x.all<Pick<Batch, 'id' | 'expiry' | 'lot' | 'qty' | 'box_price'>>(
        'SELECT id, expiry, lot, qty, box_price FROM batches WHERE product_id = ? AND qty > 0 AND (expiry IS NULL OR expiry >= ?) ORDER BY expiry IS NULL, expiry, id',
        i.id, x.today()),

    'products.alternatives': (i: { id: number }): ProductRow[] => {
      const p = product(i.id);
      if (!p.ingredient) return [];
      return x.db.prepare(`${ROW} WHERE p.archived = 0 AND p.id <> @id AND p.ingredient = @ing COLLATE NOCASE ORDER BY stock > 0 DESC, p.box_price LIMIT 50`)
        .all({ id: p.id, ing: p.ingredient, today: x.today() }) as ProductRow[];
    },

    'products.lists': () => ({
      categories: x.all<{ v: string }>('SELECT DISTINCT category v FROM products WHERE category IS NOT NULL ORDER BY 1').map((r) => r.v),
      ingredients: x.all<{ v: string }>('SELECT DISTINCT ingredient v FROM products WHERE ingredient IS NOT NULL ORDER BY 1').map((r) => r.v),
    }),

    'products.save': (i: ProductInput): ProductRow => {
      x.need('products');
      const strips = int(i.strips, 'عدد الشرائط', 1, 1000);
      const pills = int(i.pills, 'عدد الأقراص', 1, 1000);
      const name = str(i.name, 'اسم الصنف');
      const data = {
        name, name_ar: opt(i.nameAr, 'الاسم العربي'), ingredient: opt(i.ingredient, 'المادة الفعالة'), category: opt(i.category, 'التصنيف'),
        shelf: opt(i.shelf, 'مكان الرف'), strips, pills, box_price: int(i.boxPrice, 'سعر العلبة', 1),
        min_boxes: int(i.minBoxes, 'حد الطلب', 0, 1e6), controlled: i.controlled ? 1 : 0,
      };
      const search = normalize([data.name, data.name_ar, data.ingredient].filter(Boolean).join(' '));
      const twin = x.get<{ id: number }>('SELECT id FROM products WHERE archived = 0 AND name = ? COLLATE NOCASE AND id <> ?', name, i.id ?? 0);
      if (twin) fail('يوجد صنف بنفس الاسم. أضف التركيز أو الشكل للاسم للتفرقة بينهما');
      let id = i.id;
      if (id) {
        const old = product(id);
        changePack(old, strips, pills);
        x.run(`UPDATE products SET ${Object.keys(data).map((k) => `${k} = ?`).join(', ')}, search = ? WHERE id = ?`, ...Object.values(data), search, id);
        if (old.box_price !== data.box_price) {
          x.run('UPDATE batches SET box_price = ? WHERE product_id = ? AND qty > 0', data.box_price, id);
          x.audit('تغيير سعر', `${name}: ${old.box_price / 100} ← ${data.box_price / 100}`);
        }
      } else {
        id = x.insert('products', { ...data, search, created_at: x.now() });
      }
      saveBarcodes(id, i.barcodes);
      return row(id);
    },

    'products.makeBarcode': (i: { id: number }) => {
      x.need('products');
      const code = internalBarcode(product(i.id).id);
      x.run('INSERT OR IGNORE INTO barcodes VALUES (?, ?)', code, i.id);
      return code;
    },

    'products.archive': (i: { id: number; archived: boolean }) => {
      x.need('products');
      const p = product(i.id);
      if (i.archived && x.get('SELECT 1 FROM batches WHERE product_id = ? AND qty > 0', p.id)) fail('يوجد رصيد من هذا الصنف. صفّر الكمية من الجرد أولًا');
      if (!i.archived && x.get('SELECT 1 FROM products WHERE archived = 0 AND name = ? COLLATE NOCASE', p.name)) fail('يوجد صنف نشط بنفس الاسم');
      if (i.archived) {
        x.run('DELETE FROM barcodes WHERE product_id = ?', p.id);
        x.run('DELETE FROM shortages WHERE product_id = ?', p.id);
      }
      x.run('UPDATE products SET archived = ? WHERE id = ?', i.archived ? 1 : 0, p.id);
      x.audit(i.archived ? 'إيقاف صنف' : 'تفعيل صنف', p.name);
    },

    'products.history': (i: { id: number }) => {
      x.need('stock');
      return x.all<{ id: number; at: string; type: string; qty: number; balance: number; expiry: string | null; note: string | null; ref_id: number | null; user: string; total: number }>(
        `SELECT m.id, m.at, m.type, m.qty, m.balance, b.expiry, m.note, m.ref_id, u.name user,
           SUM(m.qty) OVER (ORDER BY m.id) total
         FROM movements m JOIN batches b ON b.id = m.batch_id JOIN users u ON u.id = m.user_id WHERE m.product_id = ? ORDER BY m.id DESC LIMIT 300`, i.id);
    },

    'stock.opening': (i: OpeningInput) => {
      x.need('products');
      const p = product(i.productId);
      const expiry = i.expiry === null ? null : date(i.expiry, 'تاريخ الصلاحية');
      if (expiry && expiry < x.today()) fail('هذا التاريخ منتهي الصلاحية');
      const batchId = x.insert('batches', {
        product_id: p.id, expiry, lot: opt(i.lot, 'رقم التشغيلة', 40), box_cost: int(i.boxCost, 'سعر الشراء'), box_price: p.box_price, created_at: x.now(),
      });
      x.move(batchId, int(i.qty, 'الكمية', 1, 1e7), 'opening');
      return row(p.id);
    },

    'stock.list': (i: { q?: string; filter: 'all' | 'expired' | 'soon'; days?: number; productId?: number }): BatchRow[] => {
      x.need('stock');
      const m = like(i.q ?? '', 'p.search');
      const limit = addDaysText(x, int(i.days ?? 90, 'المدة', 1, 1000));
      const filter = i.filter === 'expired' ? ' AND b.expiry < ?' : i.filter === 'soon' ? ' AND b.expiry >= ? AND b.expiry <= ?' : '';
      const args = i.filter === 'expired' ? [x.today()] : i.filter === 'soon' ? [x.today(), limit] : [];
      return withCost(x.all<BatchRow>(
        `SELECT b.*, p.name product, p.name_ar, p.strips, p.pills, p.shelf, s.name supplier
         FROM batches b JOIN products p ON p.id = b.product_id LEFT JOIN parties s ON s.id = b.supplier_id
         WHERE b.qty > 0 ${m.sql}${filter}${i.productId ? ' AND p.id = ?' : ''}
         ORDER BY ${i.filter === 'all' ? 'p.name COLLATE NOCASE, b.expiry IS NULL, b.expiry' : 'b.expiry, p.name COLLATE NOCASE'} LIMIT 1000`,
        ...m.args, ...args, ...(i.productId ? [i.productId] : [])));
    },

    /** Stocktake: the person types what is really on the shelf; `expected` guards against a sale that happened meanwhile. */
    'stock.count': (i: { batchId: number; expected: number; counted: number; note?: string }) => {
      x.need('stock');
      const b = x.get<Batch>('SELECT * FROM batches WHERE id = ?', i.batchId) ?? fail('التشغيلة غير موجودة');
      if (b.qty !== i.expected) fail('تغيرت الكمية أثناء الجرد. راجع الرقم الجديد ثم احفظ');
      return x.move(b.id, int(i.counted, 'الكمية الفعلية', 0, 1e7) - b.qty, 'count', { note: opt(i.note, 'ملاحظة') });
    },

    'stock.writeOff': (i: { batchId: number; qty: number; type: 'damage' | 'expired'; note?: string }) => {
      x.need('stock');
      x.move(i.batchId, -int(i.qty, 'الكمية', 1, 1e7), i.type === 'expired' ? 'expired' : 'damage', { note: opt(i.note, 'ملاحظة') });
    },

    'stock.editBatch': (i: { batchId: number; expiry: string | null; lot?: string; boxPrice: number }) => {
      x.need('stock');
      const b = x.get<Batch & { name: string }>('SELECT b.*, p.name FROM batches b JOIN products p ON p.id = b.product_id WHERE b.id = ?', i.batchId) ?? fail('التشغيلة غير موجودة');
      const boxPrice = int(i.boxPrice, 'سعر العلبة', 1);
      if (boxPrice !== b.box_price) x.need('products');
      const expiry = i.expiry === null ? null : date(i.expiry, 'تاريخ الصلاحية');
      x.run('UPDATE batches SET expiry = ?, lot = ?, box_price = ? WHERE id = ?', expiry, opt(i.lot, 'رقم التشغيلة', 40), boxPrice, b.id);
      x.audit('تعديل تشغيلة', `${b.name}: ${b.expiry ?? 'بدون'} ← ${expiry ?? 'بدون'}، ${b.box_price / 100} ← ${boxPrice / 100}`);
    },

    'shortages.list': () => {
      const month = addDaysText(x, -30);
      const rows = x.all<{ id: number; name: string; strips: number; pills: number; min_boxes: number; box_price: number; stock: number; sold: number; status: string | null; manual: number; note: string | null }>(
        `SELECT * FROM (
          SELECT p.id, p.name, p.strips, p.pills, p.min_boxes, p.box_price,
            (SELECT COALESCE(SUM(qty), 0) FROM batches WHERE product_id = p.id AND qty > 0 AND (expiry IS NULL OR expiry >= ?)) stock,
            (SELECT COALESCE(SUM(si.qty - si.returned), 0) FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE si.product_id = p.id AND s.at >= ?) sold,
            h.status, h.id IS NOT NULL manual, h.note
          FROM products p LEFT JOIN shortages h ON h.product_id = p.id WHERE p.archived = 0
        ) WHERE manual OR (min_boxes > 0 AND stock <= min_boxes * strips * pills) OR (stock = 0 AND sold > 0)
        ORDER BY status = 'ordered', name COLLATE NOCASE`, x.today(), month);
      return {
        products: rows.map((r) => {
          const units = r.strips * r.pills;
          return { ...r, suggest: Math.max(1, Math.ceil((Math.max(r.min_boxes * 2 * units, r.sold) - r.stock) / units)) };
        }),
        notes: x.all<{ id: number; name: string; note: string | null; status: string; at: string }>('SELECT id, name, note, status, at FROM shortages WHERE product_id IS NULL ORDER BY status DESC, id DESC'),
      };
    },
    'shortages.add': (i: { productId?: number; name?: string; note?: string }) => {
      const note = opt(i.note, 'ملاحظة');
      if (i.productId) {
        x.run(`INSERT INTO shortages (product_id, note, status, at, user_id) VALUES (?, ?, 'open', ?, ?)
          ON CONFLICT (product_id) DO UPDATE SET status = 'open', note = COALESCE(excluded.note, note)`, product(i.productId).id, note, x.now(), x.me());
      } else x.insert('shortages', { name: str(i.name, 'اسم الصنف'), note, at: x.now(), user_id: x.me() });
    },
    'shortages.mark': (i: { productId?: number; id?: number; status: 'open' | 'ordered' | 'remove' }) => {
      if (i.productId && i.status === 'ordered') {
        x.run(`INSERT INTO shortages (product_id, status, at, user_id) VALUES (?, 'ordered', ?, ?)
          ON CONFLICT (product_id) DO UPDATE SET status = 'ordered'`, i.productId, x.now(), x.me());
      } else if (i.productId) x.run('DELETE FROM shortages WHERE product_id = ?', i.productId);
      else if (i.status === 'remove') x.run('DELETE FROM shortages WHERE id = ? AND product_id IS NULL', i.id);
      else x.run('UPDATE shortages SET status = ? WHERE id = ? AND product_id IS NULL', i.status, i.id);
    },
  };
};
