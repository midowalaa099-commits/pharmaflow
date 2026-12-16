import { Bike, CalendarClock, CalendarX2, HardDriveDownload, NotebookPen, PackageSearch, ScanLine, ShoppingBasket, TriangleAlert, Truck, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { type Page, today, useApi, useCan, useSession } from './lib';
import { Button, cx, Money } from './kit';

export function Home() {
  const { go, user } = useSession();
  const can = useCan();
  const { data: d } = useApi('home.summary', {});
  const { data: shortages } = useApi('shortages.list', {});
  if (!d) return null;
  const short = (shortages?.products.filter((p) => p.status !== 'ordered').length ?? 0) + (shortages?.notes.filter((n) => n.status === 'open').length ?? 0);
  const age = d.externalBackup ? Math.round((Date.parse(today()) - Date.parse(d.externalBackup.slice(0, 10))) / 864e5) : null;
  const tasks: [boolean, 'bad' | 'warn', ReactNode, string, string, Page, string?][] = [
    [can('stock') && d.expired > 0, 'bad', <CalendarX2 />, `كميات منتهية الصلاحية على الرف: ${d.expired}`, 'افصلها الآن', 'stock', 'expired'],
    [can('stock') && d.soon > 0, 'warn', <CalendarClock />, `كميات قاربت على الانتهاء: ${d.soon}`, 'راجعها', 'stock', 'soon'],
    [short > 0, 'warn', <PackageSearch />, `أصناف ناقصة: ${short}`, 'افتح الكشف', 'shortages'],
    [d.deliveries > 0, 'warn', <Bike />, `طلبات مع الطيار لم تُحصّل: ${d.deliveries}`, 'سجل التحصيل', 'delivery'],
    [can('admin') && (age === null || age > 3), 'bad', <HardDriveDownload />, age === null ? 'لا توجد نسخة احتياطية خارج الجهاز' : `آخر نسخة على الفلاشة منذ ${age} يوم`, 'أعدّ النسخ الآن', 'settings', 'backup'],
  ];
  const open = tasks.filter(([show]) => show);
  return <div className="home">
    {d.clockBehind && <div className="alarm" role="alert"><TriangleAlert /><div><strong>تاريخ الجهاز غير صحيح</strong><p>توجد حركات مسجلة بتاريخ بعد اليوم. صحح تاريخ ويندوز قبل البيع، حتى لا يُباع دواء منتهي. غالبًا بطارية اللوحة الأم تحتاج تغييرًا.</p></div></div>}
    <header className="home-head"><div><h1>أهلًا {user.name}</h1><p>{new Date().toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
      <div className="home-sum"><span>{can('sales') ? 'مبيعات اليوم' : 'مبيعاتي اليوم'}</span><strong><Money v={d.sales.total} /></strong><small>عدد الفواتير: {d.sales.count}{d.profit !== null && <>، صافي الربح <Money v={d.profit} /></>}</small></div></header>
    {d.products === 0 && can('products') ? <section className="first panel"><h2>لنبدأ بتسجيل الأصناف</h2><ol className="steps"><li>وصّل القارئ وجرّبه من الإعدادات.</li><li>افتح الأصناف ومرر علب الرف واحدة بعد الأخرى. كل علبة جديدة تفتح نموذجها جاهزًا.</li><li>اختر فلاشة للنسخ الاحتياطي، ثم ابدأ البيع.</li></ol><div className="actions"><Button kind="main" onClick={() => go('products')}><ScanLine />تسجيل الأصناف</Button><Button onClick={() => go('settings', 'scanner')}>تجربة القارئ</Button></div></section> : null}
    <section><h2>يحتاج انتباهك</h2>{!open.length ? <p className="calm">لا شيء الآن. كل الأصناف سليمة والنسخ الاحتياطي يعمل.</p> : <ul className="tasks">{open.map(([, kind, icon, text, action, page, arg]) => <li key={text} className={cx('task', kind)}>{icon}<span>{text}</span><Button onClick={() => go(page, arg)}>{action}</Button></li>)}</ul>}</section>
    <section><h2>ابدأ</h2><div className="starts">{([[can('sell'), <ShoppingBasket />, 'بيع', 'pos'], [can('purchases'), <Truck />, 'فاتورة شراء', 'purchases', 'new'], [can('products'), <ScanLine />, 'صنف جديد', 'products', 'new'], [true, <NotebookPen />, 'النواقص', 'shortages'], [can('customers'), <Users />, 'تحصيل آجل', 'customers']] as [boolean, ReactNode, string, Page, string?][]).filter(([s]) => s).map(([, icon, l, p, a]) => <button type="button" key={l} onClick={() => go(p, a)}>{icon}{l}</button>)}</div></section>
  </div>;
}
