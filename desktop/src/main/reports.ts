import { addDaysText, like } from './catalog';
import { type Core, date, int } from './core';

export const reports = (x: Core) => {
  const num = (sql: string, ...args: unknown[]) => x.get<{ n: number }>(sql, ...args)!.n ?? 0;

  function totals(a: string, b: string) {
    const s = x.get<{ count: number; subtotal: number; discount: number; fees: number; cost: number }>(
      `SELECT COUNT(*) count, COALESCE(SUM(subtotal),0) subtotal, COALESCE(SUM(discount),0) discount, COALESCE(SUM(cost),0) cost,
       COALESCE(SUM(CASE WHEN delivery = 'returned' THEN 0 ELSE delivery_fee END),0) fees FROM sales WHERE at >= ? AND at <= ?`, a, b)!;
    const r = x.get<{ refunds: number; back: number; lost: number }>(
      `SELECT COALESCE(SUM(ri.refund),0) refunds, COALESCE(SUM(CASE WHEN restocked THEN ri.cost ELSE 0 END),0) back, COALESCE(SUM(CASE WHEN restocked THEN 0 ELSE ri.cost END),0) lost
       FROM return_items ri JOIN returns r ON r.id = ri.return_id WHERE r.at >= ? AND r.at <= ?`, a, b)!;
    const revenue = s.subtotal - s.discount + s.fees - r.refunds;
    // Goods that came back but could not be resold are a stock loss, not a cost of sales.
    const cogs = s.cost - r.back - r.lost;
    const expenses = -num("SELECT COALESCE(SUM(amount),0) n FROM cash WHERE type = 'expense' AND at >= ? AND at <= ?", a, b);
    const stockLoss = r.lost
      - num("SELECT COALESCE(SUM(cost),0) n FROM movements WHERE type IN ('count','damage','expired') AND at >= ? AND at <= ?", a, b)
      + num('SELECT COALESCE(SUM(cost - amount),0) n FROM supplier_returns WHERE at >= ? AND at <= ?', a, b);
    const drawerGap = num("SELECT COALESCE(SUM(amount),0) n FROM cash WHERE type = 'difference' AND at >= ? AND at <= ?", a, b);
    const gross = revenue - cogs;
    return { ...s, refunds: r.refunds, revenue, cogs, gross, expenses, stockLoss, drawerGap, net: gross - expenses - stockLoss + drawerGap };
  }

  return {
    'reports.summary': (i: { from: string; to: string }) => {
      x.need('reports');
      const a = date(i.from, 'من');
      const b = `${date(i.to, 'إلى')} 99`;
      return {
        ...totals(a, b),
        days: x.all<{ day: string; total: number }>(
          `SELECT day, SUM(v) total FROM (
             SELECT substr(at,1,10) day, subtotal - discount + CASE WHEN delivery = 'returned' THEN 0 ELSE delivery_fee END v FROM sales WHERE at >= ? AND at <= ?
             UNION ALL SELECT substr(at,1,10), -refund FROM returns WHERE at >= ? AND at <= ?) GROUP BY day ORDER BY day`, a, b, a, b),
        users: x.all<{ name: string; count: number; total: number; discount: number }>(
          'SELECT u.name, COUNT(*) count, SUM(s.total) total, SUM(s.discount) discount FROM sales s JOIN users u ON u.id = s.user_id WHERE s.at >= ? AND s.at <= ? GROUP BY u.id ORDER BY total DESC', a, b),
        expenseRows: x.all<{ name: string; total: number }>(
          "SELECT category name, -SUM(amount) total FROM cash WHERE type = 'expense' AND at >= ? AND at <= ? GROUP BY category ORDER BY total DESC", a, b),
      };
    },
    'reports.products': (i: { from: string; to: string; q?: string }) => {
      x.need('reports');
      const m = like(i.q ?? '', 'p.search');
      return x.all<{ id: number; name: string; strips: number; pills: number; qty: number; revenue: number; profit: number }>(
        `SELECT p.id, p.name, p.strips, p.pills, SUM(v.qty) qty, SUM(v.net) revenue, SUM(v.net - v.cost) profit FROM (
           SELECT si.product_id, si.qty, si.net, si.cost FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.at >= ? AND s.at <= ?
           UNION ALL SELECT si.product_id, -ri.qty, -ri.refund, -ri.cost FROM return_items ri JOIN returns r ON r.id = ri.return_id JOIN sale_items si ON si.id = ri.sale_item_id WHERE r.at >= ? AND r.at <= ?
         ) v JOIN products p ON p.id = v.product_id WHERE 1=1${m.sql} GROUP BY p.id ORDER BY revenue DESC LIMIT 2000`,
        date(i.from, 'من'), `${date(i.to, 'إلى')} 99`, i.from, `${i.to} 99`, ...m.args);
    },
    /** Stock that has not moved: money sitting on the shelf. */
    'reports.slow': (i: { days: number }) => {
      x.need('reports');
      const since = addDaysText(x, -int(i.days, 'المدة', 1, 1000));
      return x.all<{ id: number; name: string; strips: number; pills: number; stock: number; value: number; last_sale: string | null }>(
        `SELECT * FROM (SELECT p.id, p.name, p.strips, p.pills, SUM(b.qty) stock, CAST(ROUND(SUM(b.qty * b.box_cost / (p.strips * p.pills))) AS INTEGER) value, MIN(b.created_at) first_in,
           (SELECT MAX(s.at) FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE si.product_id = p.id) last_sale
         FROM products p JOIN batches b ON b.product_id = p.id AND b.qty > 0 GROUP BY p.id)
         WHERE COALESCE(last_sale, first_in) < ? ORDER BY value DESC LIMIT 1000`, since);
    },
    'reports.capital': () => {
      x.need('reports');
      const s = x.get<{ cost: number; price: number; expired: number; items: number }>(
        `SELECT CAST(COALESCE(ROUND(SUM(b.qty * b.box_cost / (p.strips * p.pills))),0) AS INTEGER) cost, CAST(COALESCE(ROUND(SUM(b.qty * 1.0 * b.box_price / (p.strips * p.pills))),0) AS INTEGER) price,
           CAST(COALESCE(ROUND(SUM(CASE WHEN b.expiry < ? THEN b.qty * b.box_cost / (p.strips * p.pills) ELSE 0 END)),0) AS INTEGER) expired, COUNT(DISTINCT p.id) items
         FROM batches b JOIN products p ON p.id = b.product_id WHERE b.qty > 0`, x.today())!;
      const debt = (kind: string) => num('SELECT COALESCE(SUM(l.amount),0) n FROM ledger l JOIN parties p ON p.id = l.party_id WHERE p.kind = ?', kind);
      const cash = num('SELECT COALESCE(SUM(amount),0) n FROM cash');
      const onRoad = num("SELECT COALESCE(SUM(due),0) n FROM sales WHERE delivery = 'out'");
      const customers = debt('customer');
      const suppliers = debt('supplier');
      return { ...s, customers, suppliers, cash, onRoad, capital: s.cost + customers + cash + onRoad - suppliers };
    },
    'reports.stockLoss': (i: { from: string; to: string }) => {
      x.need('reports');
      return x.all<{ id: number; at: string; name: string; strips: number; pills: number; type: string; qty: number; cost: number; note: string | null; user: string }>(
        `SELECT m.id, m.at, p.name, p.strips, p.pills, m.type, m.qty, m.cost, m.note, u.name user FROM movements m JOIN products p ON p.id = m.product_id JOIN users u ON u.id = m.user_id
         WHERE m.type IN ('count','damage','expired') AND m.at >= ? AND m.at <= ? ORDER BY m.id DESC LIMIT 2000`, date(i.from, 'من'), `${date(i.to, 'إلى')} 99`);
    },
    'reports.controlled': (i: { from: string; to: string }) => {
      if (!x.can('stock')) x.need('reports');
      return x.all<{ id: number; sale_id: number; at: string; name: string; strips: number; pills: number; qty: number; patient: string | null; doctor: string | null; user: string }>(
        `SELECT si.id, s.id sale_id, s.at, si.name, si.strips, si.pills, si.qty - si.returned qty, s.patient, s.doctor, u.name user
         FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN products p ON p.id = si.product_id JOIN users u ON u.id = s.user_id
         WHERE p.controlled = 1 AND si.qty > si.returned AND s.at >= ? AND s.at <= ? ORDER BY s.id DESC LIMIT 2000`, date(i.from, 'من'), `${date(i.to, 'إلى')} 99`);
    },

    'home.summary': () => {
      const today = x.today();
      const soon = addDaysText(x, Number(x.setting('expiry_days')));
      const mine = x.can('sales') ? '' : ` AND user_id = ${x.me()}`;
      const s = x.get<{ count: number; total: number }>(`SELECT COUNT(*) count, COALESCE(SUM(total - CASE WHEN delivery = 'returned' THEN delivery_fee ELSE 0 END - refunded),0) total FROM sales WHERE at >= ?${mine}`, today)!;
      const last = x.get<{ at: string | null }>('SELECT MAX(at) at FROM movements')!.at;
      return {
        sales: s,
        profit: x.can('reports') ? totals(today, `${today} 99`).net : null,
        expired: num('SELECT COUNT(*) n FROM batches WHERE qty > 0 AND expiry < ?', today),
        soon: num('SELECT COUNT(*) n FROM batches WHERE qty > 0 AND expiry >= ? AND expiry <= ?', today, soon),
        deliveries: num("SELECT COUNT(*) n FROM sales WHERE delivery = 'out'"),
        debts: x.can('customers') ? num("SELECT COALESCE(SUM(l.amount),0) n FROM ledger l JOIN parties p ON p.id = l.party_id WHERE p.kind = 'customer'") : null,
        products: num('SELECT COUNT(*) n FROM products WHERE archived = 0'),
        externalBackup: x.setting('last_external_backup') || null,
        // A dead motherboard battery resets the date on old computers, which would let expired medicine be sold.
        clockBehind: !!last && last.slice(0, 10) > today,
      };
    },
  };
};
