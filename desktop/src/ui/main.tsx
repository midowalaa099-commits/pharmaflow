import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-700.css';
import '@fontsource/ibm-plex-sans-arabic/latin-400.css';
import '@fontsource/ibm-plex-sans-arabic/latin-600.css';
import '@fontsource/ibm-plex-sans-arabic/latin-700.css';
import { BarChart3, Bike, Boxes, CircleUserRound, ClipboardCheck, House, KeyRound, LogOut, NotebookPen, ReceiptText, RotateCcw, Settings2, ShoppingBasket, Store, Truck, Users, Wallet } from 'lucide-react';
import { Component, type ReactNode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { type Perm, ROLES, type SessionUser } from '../shared/access';
import { Cash, CloseShift } from './cash';
import { Home } from './home';
import { Button, cx, Field, Text } from './kit';
import { api, dismiss, native, type Page, problem, type Session, SessionContext, toast, useAction, useApi, useToasts } from './lib';
import { Parties } from './parties';
import { Pos } from './pos';
import { Products } from './products';
import { Purchases } from './purchases';
import { Reports } from './reports';
import { DeliveryPage, Sales } from './sales';
import { startScanner } from './scan';
import { RecoveryCode, Settings } from './settings';
import { Shortages, Stock } from './stock';
import './style.css';

const NAV: [Page, string, typeof House, Perm | null][] = [
  ['home', 'الرئيسية', House, null], ['pos', 'البيع', ShoppingBasket, 'sell'], ['sales', 'الفواتير والمرتجعات', ReceiptText, 'sell'], ['delivery', 'التوصيل', Bike, 'sell'],
  ['products', 'الأصناف', Boxes, null], ['stock', 'الجرد والصلاحية', ClipboardCheck, 'stock'], ['shortages', 'النواقص', NotebookPen, null], ['purchases', 'المشتريات', Truck, 'purchases'],
  ['suppliers', 'الموردون', Store, 'purchases'], ['customers', 'العملاء والآجل', Users, 'customers'], ['cash', 'الخزينة والورديات', Wallet, 'cash'], ['reports', 'التقارير', BarChart3, 'reports'], ['settings', 'الإعدادات', Settings2, null],
];

/** The pharmacy cross, drawn as two crossing strips of tablets. */
export const Cross = () => <svg className="cross" viewBox="0 0 48 48" aria-hidden="true"><path d="M17 3h14v14h14v14H31v14H17V31H3V17h14z" />{[[24, 10], [24, 24], [24, 38], [10, 24], [38, 24]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="4" />)}</svg>;

function Toasts() {
  return <div className="toasts" aria-live="assertive">{useToasts().map((t) => <button type="button" key={t.id} className={cx('toast', t.bad && 'bad')} onClick={() => dismiss(t.id)}>{t.text}</button>)}</div>;
}

type State = Awaited<ReturnType<(typeof api)['app.state']>>;
function App() {
  const [state, setState] = useState<State | null>(null);
  const [recovery, setRecovery] = useState<string | null>(null);
  const load = () => api['app.state']().then(setState, problem);
  useEffect(() => { load(); }, []);
  if (!state) return null;
  if (recovery) return <div className="gate"><RecoveryCode code={recovery} onDone={() => { setRecovery(null); load(); }} /></div>;
  if (!state.ready) return <Setup onDone={setRecovery} />;
  if (!state.user) return <Login state={state} onIn={load} onRecovery={setRecovery} />;
  return <Shell key={state.user.id} user={state.user} pharmacy={state.pharmacy} onOut={load} />;
}

function Setup({ onDone }: { onDone(code: string): void }) {
  const [f, setF] = useState({ pharmacy: '', phone: '', address: '', owner: '', password: '', again: '' });
  const put = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  const [run, busy] = useAction();
  return <div className="gate"><form className="panel setup" onSubmit={(e) => { e.preventDefault(); if (f.password !== f.again) return toast('كلمتا المرور غير متطابقتين', true); run(async () => onDone((await api['app.setup'](f)).recovery)); }}>
    <Cross /><h1>إعداد الصيدلية</h1><p>مرة واحدة فقط. كل البيانات تُحفظ على هذا الجهاز ولا تحتاج إلى إنترنت.</p>
    <div className="grid"><Field label="اسم الصيدلية" wide><Text autoFocus value={f.pharmacy} onValue={put('pharmacy')} required /></Field><Field label="التليفون"><Text dir="ltr" value={f.phone} onValue={put('phone')} /></Field><Field label="العنوان"><Text value={f.address} onValue={put('address')} /></Field><Field label="اسمك" wide><Text value={f.owner} onValue={put('owner')} required /></Field>
      <Field label="كلمة المرور" hint="4 حروف أو أرقام على الأقل"><Text type="password" dir="ltr" autoComplete="new-password" value={f.password} onValue={put('password')} /></Field><Field label="اكتبها مرة أخرى"><Text type="password" dir="ltr" autoComplete="new-password" value={f.again} onValue={put('again')} /></Field></div>
    <Button kind="main" type="submit" className="tall" disabled={busy || !f.pharmacy.trim() || !f.owner.trim() || f.password.length < 4}>ابدأ</Button><Button kind="quiet" disabled={busy} onClick={() => run(() => native.restore())}><RotateCcw />عندي نسخة احتياطية من جهاز آخر</Button></form></div>;
}

function Login({ state, onIn, onRecovery }: { state: State; onIn(): void; onRecovery(code: string): void }) {
  const [who, setWho] = useState(state.users.length === 1 ? state.users[0].id : null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [run, busy] = useAction();
  const user = state.users.find((u) => u.id === who);
  return <div className="gate"><div className="panel login"><Cross /><h1>{state.pharmacy}</h1>
    {code !== null ? <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => onRecovery((await api['auth.recover']({ code, password })).recovery)); }}><Field label="كود الاسترجاع"><Text dir="ltr" autoFocus value={code} onValue={setCode} placeholder="XXXX-XXXX-XXXX" /></Field><Field label="كلمة مرور جديدة لصاحب الصيدلية"><Text type="password" dir="ltr" value={password} onValue={setPassword} /></Field><Button kind="main" type="submit" className="tall" disabled={busy || password.length < 4}>تغيير كلمة المرور والدخول</Button><Button kind="quiet" onClick={() => { setCode(null); setPassword(''); }}>رجوع</Button></form>
      : !user ? <><p>من سيعمل الآن؟</p><div className="people">{state.users.map((u, i) => <button type="button" key={u.id} autoFocus={i === 0} onClick={() => setWho(u.id)}><CircleUserRound /><span>{u.name}<small>{ROLES[u.role].name}</small></span></button>)}</div></>
        : <form className="stack" onSubmit={(e) => { e.preventDefault(); run(() => api['auth.login']({ id: user.id, password })).then((ok) => { if (ok) onIn(); else setPassword(''); }); }}><div className="chosen"><CircleUserRound /><span>{user.name}</span>{state.users.length > 1 && <Button kind="quiet" onClick={() => { setWho(null); setPassword(''); }}>تغيير</Button>}</div><Field label="كلمة المرور"><Text type="password" dir="ltr" autoFocus value={password} onValue={setPassword} /></Field><Button kind="main" type="submit" className="tall" disabled={busy || !password}>دخول</Button>{user.role === 'owner' && <Button kind="quiet" onClick={() => { setCode(''); setPassword(''); }}><KeyRound />نسيت كلمة المرور</Button>}</form>}
  </div></div>;
}

function Shell({ user, pharmacy, onOut }: { user: SessionUser; pharmacy: string; onOut(): void }) {
  const [at, setAt] = useState<{ page: Page; arg?: string; n: number }>({ page: user.perms.includes('reports') ? 'home' : user.perms.includes('sell') ? 'pos' : 'home', n: 0 });
  const [closing, setClosing] = useState(false);
  const { data: shift } = useApi('shift.current', {});
  const go = (page: Page, arg?: string) => setAt((o) => ({ page, arg, n: o.n + 1 }));
  const logout = () => api['auth.logout']().then(onOut, problem);
  const session: Session = { user, pharmacy, page: at.page, arg: at.arg, go, logout };
  const nav = NAV.filter(([p, , , perm]) => !perm || user.perms.includes(perm) || (p === 'reports' && user.perms.includes('stock')));
  const pages: Record<Page, () => ReactNode> = { home: () => <Home />, pos: () => <Pos />, sales: () => <Sales />, delivery: () => <DeliveryPage />, products: () => <Products />, stock: () => <Stock />, shortages: () => <Shortages />, purchases: () => <Purchases />, customers: () => <Parties kind="customer" />, suppliers: () => <Parties kind="supplier" />, cash: () => <Cash />, reports: () => <Reports />, settings: () => <Settings view={at.arg} /> };
  return <SessionContext.Provider value={session}><div className="shell">
    <nav className="side" aria-label="القائمة"><div className="brand"><Cross /><span>{pharmacy}</span></div>
      <div className="side-links">{nav.map(([p, label, Icon]) => <button type="button" key={p} aria-current={p === at.page ? 'page' : undefined} onClick={() => go(p)}><Icon /><span>{label}</span></button>)}</div>
      <div className="side-foot"><div>{user.name}</div>{shift && user.perms.includes('sell') && <button type="button" onClick={() => setClosing(true)}><Wallet />إغلاق الوردية</button>}<button type="button" onClick={logout}><LogOut />تغيير المستخدم</button></div></nav>
    <main key={at.n} className={cx('content', at.page === 'pos' && 'full')}><Guard>{pages[at.page]()}</Guard></main>
    {closing && <CloseShift onClose={() => setClosing(false)} />}</div></SessionContext.Provider>;
}

/** One broken screen must not take the whole program down in the middle of the day. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div className="empty"><strong>تعذر عرض هذه الشاشة</strong><div>بياناتك محفوظة.</div><Button kind="main" onClick={() => location.reload()}>إعادة تحميل البرنامج</Button></div> : this.props.children; }
}

startScanner();
createRoot(document.getElementById('root')!).render(<Guard><App /><Toasts /></Guard>);
