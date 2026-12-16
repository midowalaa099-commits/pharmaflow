import { CheckCircle2, FolderOpen, HardDriveDownload, Plus, ScanLine } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SettingKey } from '../main/core';
import { type Perm, PERMS, ROLES } from '../shared/access';
import { parseScan, type Scan } from '../shared/gs1';
import { expiryText } from '../shared/units';
import { api, native, problem, toast, useAction, useApi, useCan, whenText } from './lib';
import { Button, Check, Empty, Field, FormModal, PageHead, Segments, Select, Table, Tag, Text } from './kit';
import { printLabels, printSheet } from './print';
import { useScan } from './scan';

type View = 'scanner' | 'backup' | 'general' | 'printers' | 'users' | 'log' | 'password';
export function Settings({ view: start = 'scanner' }: { view?: string }) {
  const can = useCan();
  const [view, setView] = useState<View>(start as View);
  const views: [View, string][] = [['scanner', 'قارئ الباركود'], ...(can('admin') ? [['backup', 'النسخ الاحتياطي'], ['general', 'بيانات الصيدلية'], ['printers', 'الطابعات'], ['users', 'المستخدمون'], ['log', 'سجل التعديلات']] as [View, string][] : []), ['password', 'كلمة المرور']];
  return <><PageHead title="الإعدادات" /><div className="toolbar"><Segments label="القسم" value={view} onValue={setView} options={views} /></div>
    {view === 'scanner' && <Scanner />}{view === 'backup' && <Backup />}{view === 'general' && <General />}{view === 'printers' && <Printers />}{view === 'users' && <Users />}{view === 'log' && <Log />}{view === 'password' && <Password />}</>;
}

function Scanner() {
  const [last, setLast] = useState<{ raw: string; scan: Scan } | null>(null);
  useScan((raw) => setLast({ raw, scan: parseScan(raw) }));
  const square = !!last && /^(\][A-Za-z]\d)?\x1d?01\d{14}/.test(last.raw);
  return <div className="two"><section className="panel"><h2>توصيل القارئ</h2><ol className="steps"><li>وصّل كابل القارئ في أي مدخل USB وانتظر حتى يصدر صوتًا. لا يحتاج إلى برنامج تعريف.</li><li>افتح هذه الصفحة ومرر أي علبة دواء أمام القارئ.</li><li>لو ظهر الرقم هنا، فالقارئ جاهز في كل شاشات البرنامج.</li></ol>
    <h3>لو لم يظهر شيء</h3><ul className="steps"><li>جرّب مدخل USB آخر، وتأكد أن ضوء القارئ يعمل.</li><li>من كتيب القارئ، مرر كود "USB Keyboard" أو "HID Keyboard".</li><li>من نفس الكتيب، مرر كود "Add Enter suffix" أو "Add CR".</li></ul><p className="note">لغة ويندوز، عربي أو إنجليزي، لا تؤثر على القراءة. الكود المربع يحتاج قارئ 2D.</p></section>
    <section className="panel scan-test" aria-live="polite">{!last ? <><ScanLine className="scan-art" /><h2>في انتظار أول قراءة</h2><p>مرر علبة أمام القارئ الآن</p></> : <><CheckCircle2 className="scan-art ok" /><h2>القارئ يعمل</h2><dl className="facts"><div><dt>كود الصنف</dt><dd className="num">{last.scan.code}</dd></div><div><dt>نوع الكود</dt><dd>{square ? 'مربع 2D' : 'باركود عادي'}</dd></div>
      {square && <><div><dt>الصلاحية</dt><dd>{last.scan.expiry ? expiryText(last.scan.expiry) : 'غير مقروءة'}</dd></div><div><dt>رقم التشغيلة</dt><dd className="num">{last.scan.lot ?? 'غير مقروء'}</dd></div></>}</dl>
      {square && !last.raw.slice(1).includes('\x1d') && !last.scan.lot && <p className="note">القارئ لا يرسل الفاصل بين البيانات، لذلك لا يُملأ رقم التشغيلة تلقائيًا. البيع يعمل بشكل طبيعي. لتشغيله، مرر كود "GS separator" من كتيب القارئ.</p>}</>}</section></div>;
}

function Backup() {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof native.info>> | null>(null);
  const { data: set } = useApi('settings.get', {});
  const [run, busy] = useAction();
  const load = () => native.info().then(setInfo, problem);
  useEffect(() => { load(); }, []);
  if (!info || !set) return null;
  const report = (r: { local: boolean; external: boolean | null }) => { if (!r.local) throw new Error('فشلت النسخة على الهارد. تأكد من وجود مساحة فارغة'); if (r.external === false) throw new Error('تمت النسخة على الهارد، لكن الفلاشة غير متصلة'); toast('تم عمل النسخة الاحتياطية'); };
  return <div className="two"><section className="panel"><h2>نسخة خارج الجهاز</h2><p>لو تعطل الهارد ضاعت كل البيانات، إلا إذا كانت لها نسخة على فلاشة. اختر فلاشة واتركها في الجهاز، والبرنامج ينسخ عليها كل نصف ساعة وعند الإغلاق.</p>
    <dl className="facts"><div><dt>مكان النسخ</dt><dd className="num">{set.backup_dir || 'لم يُحدد'}</dd></div><div><dt>آخر نسخة عليه</dt><dd>{info.lastExternalBackup ? whenText(info.lastExternalBackup) : 'لا توجد'}</dd></div></dl>
    <div className="actions"><Button kind="main" disabled={busy} onClick={() => run(async () => { const r = await native.chooseBackupDir(); if (r) report(r); load(); })}><FolderOpen />{set.backup_dir ? 'تغيير المكان' : 'اختيار الفلاشة'}</Button></div></section>
    <section className="panel"><h2>نسخة على الهارد</h2><dl className="facts"><div><dt>آخر نسخة</dt><dd>{info.lastBackup ? whenText(info.lastBackup) : 'لا توجد'}</dd></div><div><dt>مكان البيانات</dt><dd className="num">{info.dataDir}</dd></div><div><dt>إصدار البرنامج</dt><dd className="num">{info.version}</dd></div></dl>
      <div className="actions"><Button disabled={busy} onClick={() => run(async () => { report(await native.backup()); load(); })}><HardDriveDownload />نسخة الآن</Button><Button onClick={() => native.openDataDir().catch(problem)}>فتح المجلد</Button><Button kind="quiet" disabled={busy} onClick={() => run(() => native.restore())}>استرجاع نسخة قديمة</Button></div></section></div>;
}

function useForm(keys: SettingKey[]) {
  const { data } = useApi('settings.get', {});
  const [edits, setEdits] = useState<Partial<Record<SettingKey, string>>>({});
  const [run, busy] = useAction();
  const value = (k: SettingKey) => edits[k] ?? data?.[k] ?? '';
  return { ready: !!data, value, bind: (k: SettingKey) => ({ value: value(k), onValue: (v: string) => setEdits((o) => ({ ...o, [k]: v })) }), busy, save: () => run(async () => { await api['settings.save'](Object.fromEntries(keys.map((k) => [k, value(k).trim()]))); setEdits({}); }, 'تم الحفظ') };
}
function General() {
  const f = useForm(['pharmacy_name', 'phone', 'address', 'receipt_footer', 'max_discount', 'purchase_discount', 'expiry_days']);
  if (!f.ready) return null;
  return <form className="panel narrow" onSubmit={(e) => { e.preventDefault(); f.save(); }}><div className="grid"><Field label="اسم الصيدلية"><Text {...f.bind('pharmacy_name')} /></Field><Field label="التليفون"><Text dir="ltr" {...f.bind('phone')} /></Field><Field label="العنوان" wide><Text {...f.bind('address')} /></Field><Field label="جملة أسفل الفاتورة" wide><Text {...f.bind('receipt_footer')} /></Field>
    <Field label="أقصى خصم للعاملين %"><Text dir="ltr" inputMode="decimal" {...f.bind('max_discount')} /></Field><Field label="خصم الشراء المعتاد %" hint="يُقترح في فواتير الشراء"><Text dir="ltr" inputMode="decimal" {...f.bind('purchase_discount')} /></Field><Field label="نبهني قبل انتهاء الصلاحية بـ (يوم)"><Text dir="ltr" inputMode="numeric" {...f.bind('expiry_days')} /></Field></div><Button kind="main" type="submit" disabled={f.busy}>حفظ</Button></form>;
}
function Printers() {
  const f = useForm(['receipt_printer', 'receipt_width', 'auto_print', 'label_printer', 'label_width', 'label_height']);
  const [list, setList] = useState<[string, string][]>([]);
  useEffect(() => { native.info().then((i) => setList(i.printers.map((p) => [p.name, p.label])), problem); }, []);
  if (!f.ready) return null;
  // A printer that is switched off must still show as the chosen one.
  const options = (k: SettingKey): [string, string][] => [['', 'اسألني كل مرة'], ...list, ...(f.value(k) && !list.some(([n]) => n === f.value(k)) ? [[f.value(k), `${f.value(k)} (غير متصلة)`] as [string, string]] : [])];
  return <form className="panel narrow" onSubmit={(e) => { e.preventDefault(); f.save(); }}><h3>طابعة الفواتير</h3><div className="grid"><Field label="الطابعة"><Select {...f.bind('receipt_printer')} options={options('receipt_printer')} /></Field><Field label="عرض الورق"><Select {...f.bind('receipt_width')} options={[['80', '80 مم'], ['58', '58 مم']]} /></Field><Check label="اطبع الفاتورة تلقائيًا بعد كل بيع" checked={f.value('auto_print') === '1'} onValue={(v) => f.bind('auto_print').onValue(v ? '1' : '0')} /></div>
    <h3>طابعة ملصقات الباركود</h3><div className="grid"><Field label="الطابعة"><Select {...f.bind('label_printer')} options={options('label_printer')} /></Field><div className="grid"><Field label="عرض الملصق مم"><Text dir="ltr" {...f.bind('label_width')} /></Field><Field label="ارتفاعه مم"><Text dir="ltr" {...f.bind('label_height')} /></Field></div></div>
    <div className="actions"><Button kind="main" type="submit" disabled={f.busy}>حفظ</Button><Button onClick={() => printLabels({ name: 'ملصق تجربة', price: 1000, code: '2000000000015' }, 1).catch(problem)}>تجربة الملصق</Button></div></form>;
}

interface UserRow { id: number; name: string; role: string; active: boolean; perms: Perm[] }
function Users() {
  const { data, error } = useApi('users.list', {});
  const [edit, setEdit] = useState<UserRow | 'new' | null>(null);
  return <><div className="toolbar"><Button kind="main" onClick={() => setEdit('new')}><Plus />مستخدم جديد</Button></div><Table rows={data} error={error} onRow={setEdit} empty={null} columns={[{ head: 'الاسم', grow: true, cell: (u) => u.name }, { head: 'الوظيفة', cell: (u) => ROLES[u.role].name }, { head: 'الحالة', cell: (u) => u.active ? <Tag kind="good">يعمل</Tag> : <Tag>موقوف</Tag> }]} />{edit && <UserForm user={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}</>;
}
function UserForm({ user, onClose }: { user: UserRow | null; onClose(): void }) {
  const [name, setName] = useState(user?.name ?? '');
  const [role, setRole] = useState(user?.role ?? 'pharmacist');
  const [perms, setPerms] = useState<Perm[]>(user?.perms ?? ROLES.pharmacist.perms);
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(user?.active ?? true);
  return <FormModal title={user ? 'تعديل مستخدم' : 'مستخدم جديد'} done="تم الحفظ" valid={!!name.trim() && (!!user || password.length >= 4)} onClose={onClose} save={() => api['users.save']({ id: user?.id, name, role, perms, password: password || undefined, active })}><div className="grid"><Field label="الاسم"><Text value={name} onValue={setName} /></Field><Field label="الوظيفة"><Select value={role} onValue={(r) => { setRole(r); setPerms(ROLES[r].perms); }} options={Object.entries(ROLES).map(([k, r]) => [k, r.name])} /></Field><Field label={user ? 'كلمة مرور جديدة' : 'كلمة المرور'} hint={user ? 'اتركها فارغة للإبقاء على القديمة' : '4 حروف أو أرقام على الأقل'}><Text type="password" autoComplete="new-password" dir="ltr" value={password} onValue={setPassword} /></Field>{user && <Check label="يمكنه الدخول" checked={active} onValue={setActive} />}</div>
    <fieldset><legend>المسموح له</legend><div className="grid">{(Object.keys(PERMS) as Perm[]).map((p) => <Check key={p} label={PERMS[p]} disabled={role === 'owner'} checked={perms.includes(p)} onValue={(v) => setPerms((o) => (v ? [...o, p] : o.filter((x) => x !== p)))} />)}</div></fieldset></FormModal>;
}
function Log() {
  const { data, error } = useApi('audit.list', {});
  return <Table rows={data} error={error} empty={<Empty title="لا توجد تعديلات مسجلة" />} columns={[{ head: 'الوقت', cell: (a) => whenText(a.at) }, { head: 'المستخدم', cell: (a) => a.user }, { head: 'التعديل', cell: (a) => a.action }, { head: 'التفاصيل', grow: true, cell: (a) => a.detail }]} />;
}
function Password() {
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [run, busy] = useAction();
  return <form className="panel narrow" onSubmit={async (e) => { e.preventDefault(); if (next !== again) return toast('كلمتا المرور غير متطابقتين', true); if (await run(() => api['auth.password']({ old, password: next }), 'تم تغيير كلمة المرور')) { setOld(''); setNext(''); setAgain(''); } }}><div className="stack"><Field label="كلمة المرور الحالية"><Text type="password" dir="ltr" value={old} onValue={setOld} /></Field><Field label="كلمة المرور الجديدة"><Text type="password" dir="ltr" autoComplete="new-password" value={next} onValue={setNext} /></Field><Field label="اكتبها مرة أخرى"><Text type="password" dir="ltr" autoComplete="new-password" value={again} onValue={setAgain} /></Field></div><Button kind="main" type="submit" disabled={busy || next.length < 4}>تغيير كلمة المرور</Button></form>;
}

/** The recovery code is the only way back in when the owner forgets the password, so it has to leave the screen on paper. */
export function RecoveryCode({ code, onDone }: { code: string; onDone(): void }) {
  const [kept, setKept] = useState(false);
  return <div className="panel recovery"><h1>احتفظ بهذا الكود</h1><p>لو نسيت كلمة المرور، هذا الكود هو الطريقة الوحيدة للدخول بدون فقد البيانات. لن يظهر مرة أخرى.</p><div className="recovery-code num">{code}</div>
    <Button onClick={() => printSheet({ title: 'كود استرجاع كلمة المرور', head: ['الكود'], rows: [[code]] }).catch(problem)}>طباعة الكود</Button><Check label="كتبت الكود في مكان آمن" checked={kept} onValue={setKept} /><Button kind="main" className="tall" disabled={!kept} onClick={onDone}>متابعة</Button></div>;
}
