import { FileSpreadsheet, Printer } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { MOVE_TYPES } from '../shared/access';
import { egp, qtyText } from '../shared/units';
import { dateText, monthStart, problem, today, useApi, useCan, whenText } from './lib';
import { Button, type Column, cx, Empty, Money, PageHead, Segments, Select, Table } from './kit';
import { type Cell, printSheet, saveSheet, type Sheet } from './print';
import { Range } from './sales';

type View = 'summary' | 'products' | 'slow' | 'capital' | 'loss' | 'controlled';
export function Reports() {
  const can = useCan();
  const all = can('reports');
  const [view, setView] = useState<View>(all ? 'summary' : 'controlled');
  const [range, setRange] = useState([monthStart(), today()]);
  const r = { from: range[0], to: range[1] };
  const views: [View, string][] = [...(all ? [['summary', 'المبيعات والأرباح'], ['products', 'حركة الأصناف'], ['slow', 'الأصناف الراكدة'], ['capital', 'رأس المال'], ['loss', 'العجز والتوالف']] as [View, string][] : []), ['controlled', 'دفتر الجدول']];
  return <><PageHead title="التقارير" /><div className="toolbar"><Segments label="التقرير" value={view} onValue={setView} options={views} />{view !== 'slow' && view !== 'capital' && <Range {...r} onRange={(a, b) => setRange([a, b])} />}</div>
    {view === 'summary' && <Summary {...r} />}{view === 'products' && <Products {...r} />}{view === 'slow' && <Slow />}{view === 'capital' && <Capital />}{view === 'loss' && <Loss {...r} />}{view === 'controlled' && <Controlled {...r} />}</>;
}
type R = { from: string; to: string };
const period = (r: R) => (r.from === r.to ? dateText(r.from) : `من ${dateText(r.from)} إلى ${dateText(r.to)}`);

function Export({ sheet }: { sheet: Sheet }) {
  return <div className="export"><Button disabled={!sheet.rows.length} onClick={() => printSheet(sheet).catch(problem)}><Printer />طباعة</Button><Button disabled={!sheet.rows.length} onClick={() => saveSheet(sheet).catch(problem)}><FileSpreadsheet />Excel</Button></div>;
}
/** One list, shown on screen, on paper and in Excel. */
function Listing<T extends { id: number }>({ title, sub, rows, error, columns, empty, tools, foot }: { title: string; sub?: string; rows?: T[]; error?: string; columns: (Column<T> & { text(r: T): Cell })[]; empty: string; tools?: ReactNode; foot?: Cell[] }) {
  return <><div className="toolbar">{tools}<Export sheet={{ title, sub, head: columns.map((c) => c.head), rows: (rows ?? []).map((r) => columns.map((c) => c.text(r))), foot }} /></div><Table rows={rows} error={error} columns={columns} empty={<Empty title={empty} />} /></>;
}

function Summary(r: R) {
  const { data: d, error } = useApi('reports.summary', r);
  if (error) return <Empty title={error} />;
  if (!d) return <div className="loading" role="status">جارٍ التحميل</div>;
  const lines: [string, number, string?][] = [['المبيعات', d.subtotal], ['الخصومات', -d.discount], ['رسوم التوصيل', d.fees], ['المرتجعات', -d.refunds], ['صافي المبيعات', d.revenue, 'sub'], ['تكلفة الأدوية المباعة', -d.cogs], ['مجمل الربح', d.gross, 'sub'], ['المصروفات', -d.expenses], ['العجز والتوالف', -d.stockLoss], ['فروق الدرج', d.drawerGap], ['صافي الربح', d.net, 'net']];
  const max = Math.max(1, ...d.days.map((x) => x.total));
  return <div className="summary"><section className="panel"><div className="toolbar"><h3>من أين جاء الربح</h3><Export sheet={{ title: 'تقرير الأرباح', sub: period(r), head: ['البيان', 'المبلغ'], rows: lines.map(([l, v]) => [l, v / 100]) }} /></div>
    <div className="ladder">{lines.filter(([, v, k]) => v !== 0 || k).map(([l, v, k]) => <div key={l} className={cx('ladder-row', k)}><span>{l}</span><span className={v < 0 ? 'neg' : ''}><Money v={v} /></span></div>)}</div></section>
    <section className="panel"><h3>المبيعات كل يوم</h3>{!d.days.length ? <Empty title="لا توجد مبيعات في هذه الفترة" /> : <div className="bars" role="img" aria-label={`مبيعات ${d.days.length} يوم، أعلاها ${egp(max)}`}>{d.days.map((x) => <div key={x.day} className="bar" title={`${dateText(x.day)}: ${egp(x.total)}`}><span className="num">{d.days.length <= 12 && Math.round(x.total / 100).toLocaleString('en-US')}</span><i style={{ height: `${Math.max(1, (Math.max(0, x.total) / max) * 100)}%` }} /><small className="num">{Number(x.day.slice(8))}</small></div>)}</div>}
      <p className="note">{d.count} فاتورة{d.count > 0 && `، متوسط الفاتورة ${egp(Math.round((d.subtotal - d.discount) / d.count))}`}</p></section>
    <section className="panel"><h3>المستخدمون</h3><Table rows={d.users.map((u, id) => ({ id, ...u }))} empty={<Empty title="لا توجد مبيعات" />} columns={[{ head: 'الاسم', grow: true, cell: (u) => u.name }, { head: 'فواتير', num: true, cell: (u) => u.count }, { head: 'الخصم', num: true, cell: (u) => <Money v={u.discount} /> }, { head: 'المبيعات', num: true, cell: (u) => <Money v={u.total} /> }]} /></section>
    <section className="panel"><h3>المصروفات</h3><Table rows={d.expenseRows.map((u, id) => ({ id, ...u }))} empty={<Empty title="لا توجد مصروفات" />} columns={[{ head: 'البند', grow: true, cell: (u) => u.name }, { head: 'المبلغ', num: true, cell: (u) => <Money v={u.total} /> }]} /></section></div>;
}
function Products(r: R) {
  const [sort, setSort] = useState<'revenue' | 'profit' | 'least'>('revenue');
  const { data, error } = useApi('reports.products', r);
  const rows = data && [...data].sort((a, b) => (sort === 'least' ? a.revenue - b.revenue : b[sort] - a[sort]));
  return <Listing title="حركة الأصناف" sub={period(r)} rows={rows} error={error} empty="لا توجد مبيعات في هذه الفترة" tools={<Segments label="الترتيب" value={sort} onValue={setSort} options={[['revenue', 'الأكثر مبيعًا'], ['profit', 'الأعلى ربحًا'], ['least', 'الأقل مبيعًا']]} />} foot={rows && ['الإجمالي', '', rows.reduce((a, p) => a + p.revenue, 0) / 100, rows.reduce((a, p) => a + p.profit, 0) / 100]}
    columns={[{ head: 'الصنف', grow: true, cell: (p) => <span dir="auto">{p.name}</span>, text: (p) => p.name }, { head: 'الكمية', cell: (p) => qtyText(p.qty, p), text: (p) => qtyText(p.qty, p) }, { head: 'المبيعات', num: true, cell: (p) => <Money v={p.revenue} />, text: (p) => p.revenue / 100 }, { head: 'الربح', num: true, cell: (p) => <Money sign v={p.profit} />, text: (p) => p.profit / 100 }]} />;
}
function Slow() {
  const [days, setDays] = useState('90');
  const { data, error } = useApi('reports.slow', { days: Number(days) });
  return <Listing title="الأصناف الراكدة" rows={data} error={error} empty="لا توجد أصناف راكدة" tools={<><Select aria-label="المدة" value={days} onValue={setDays} options={[['30', 'لم تُبع منذ شهر'], ['60', 'لم تُبع منذ شهرين'], ['90', 'لم تُبع منذ 3 أشهر'], ['180', 'لم تُبع منذ 6 أشهر']]} />{!!data?.length && <span className="toolbar-sum">مجمّد فيها <Money v={data.reduce((a, p) => a + p.value, 0)} /></span>}</>}
    columns={[{ head: 'الصنف', grow: true, cell: (p) => <span dir="auto">{p.name}</span>, text: (p) => p.name }, { head: 'الموجود', cell: (p) => qtyText(p.stock, p), text: (p) => qtyText(p.stock, p) }, { head: 'آخر بيع', cell: (p) => (p.last_sale ? dateText(p.last_sale) : 'لم يُبع'), text: (p) => (p.last_sale ? dateText(p.last_sale) : 'لم يُبع') }, { head: 'قيمته بسعر الشراء', num: true, cell: (p) => <Money v={p.value} />, text: (p) => p.value / 100 }]} />;
}
function Capital() {
  const { data: d, error } = useApi('reports.capital', {});
  if (error) return <Empty title={error} />;
  if (!d) return null;
  return <section className="panel narrow"><div className="ladder">{([['بضاعة على الرف بسعر الشراء', d.cost], ['نقدية في كل الخزائن', d.cash], ['آجل على العملاء', d.customers], ['مبالغ مع الطيارين', d.onRoad], ['مستحق للموردين', -d.suppliers], ['رأس المال الحالي', d.capital, 'net']] as [string, number, string?][]).map(([l, v, k]) => <div key={l} className={cx('ladder-row', k)}><span>{l}</span><span className={v < 0 ? 'neg' : ''}><Money v={v} /></span></div>)}</div>
    <p className="note">عدد الأصناف على الرف {d.items}، وقيمتها بسعر البيع {egp(d.price)}. منها بضاعة منتهية الصلاحية بقيمة {egp(d.expired)}.</p></section>;
}
function Loss(r: R) {
  const { data, error } = useApi('reports.stockLoss', r);
  return <Listing title="العجز والتوالف" sub={period(r)} rows={data} error={error} empty="لا يوجد عجز أو توالف في هذه الفترة" tools={!!data?.length && <span className="toolbar-sum">صافي الخسارة <Money v={-data.reduce((a, m) => a + m.cost, 0)} /></span>}
    columns={[{ head: 'الوقت', cell: (m) => whenText(m.at), text: (m) => m.at }, { head: 'الصنف', grow: true, cell: (m) => <span dir="auto">{m.name}</span>, text: (m) => m.name }, { head: 'السبب', cell: (m) => MOVE_TYPES[m.type], text: (m) => MOVE_TYPES[m.type] }, { head: 'الكمية', cell: (m) => <span className={m.qty < 0 ? 'neg' : 'pos'}>{qtyText(m.qty, m)}</span>, text: (m) => qtyText(m.qty, m) }, { head: 'ملاحظة', cell: (m) => m.note, text: (m) => m.note }, { head: 'المستخدم', cell: (m) => m.user, text: (m) => m.user }, { head: 'القيمة بسعر الشراء', num: true, cell: (m) => <Money sign v={m.cost} />, text: (m) => m.cost / 100 }]} />;
}
function Controlled(r: R) {
  const { data, error } = useApi('reports.controlled', r);
  return <Listing title="دفتر أدوية الجدول" sub={period(r)} rows={data} error={error} empty="لم تُصرف أدوية جدول في هذه الفترة"
    columns={[{ head: 'الوقت', cell: (m) => whenText(m.at), text: (m) => m.at }, { head: 'الصنف', grow: true, cell: (m) => <span dir="auto">{m.name}</span>, text: (m) => m.name }, { head: 'الكمية', cell: (m) => qtyText(m.qty, m), text: (m) => qtyText(m.qty, m) }, { head: 'المريض', cell: (m) => m.patient, text: (m) => m.patient }, { head: 'الطبيب', cell: (m) => m.doctor, text: (m) => m.doctor }, { head: 'الفاتورة', cell: (m) => <span className="num">{m.sale_id}</span>, text: (m) => m.sale_id }, { head: 'صرفها', cell: (m) => m.user, text: (m) => m.user }]} />;
}
