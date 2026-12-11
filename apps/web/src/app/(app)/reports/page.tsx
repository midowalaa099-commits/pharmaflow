'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { Can, ConfirmButton, EmptyState, ErrorState, Field, Money, NativeSelect, PageHeader, RequirePermission, StatCard, TableSkeleton, errMsg, productName, useMoney } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, downloadCsv } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isMoney } from '@/lib/calc';
import { date, day, daysAgo, today } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

type Range = { from: string; to: string };
type Summary = Record<'grossSales' | 'discounts' | 'refunds' | 'netRevenue' | 'cogs' | 'grossProfit' | 'grossMarginPercent' | 'expenses' | 'netProfitEstimate' | 'stockLosses' | 'averageSale', string> & { salesCount: number; returnsCount: number };
type SeriesRow = { period: string; salesCount: number; revenue: string; cost?: string; grossProfit?: string; discount: string };
type ProductRow = { productId: string; nameAr: string; nameEn: string | null; quantitySold: number; quantityReturned: number; netQuantity: number; revenue: string; grossProfit?: string };
type LowRow = { id: string; nameAr: string; nameEn: string | null; sku: string; minStockLevel: number; stock: number; shortage: number };
type ExpRow = { batchId: string; nameAr: string; nameEn: string | null; batchNumber: string; expiryDate: string; daysToExpiry: number; quantity: number; value: string; status: string };
type PurchRep = { items: { id: string; number: number; supplier: string; purchaseDate: string; items: number; total: string; paidAmount: string }[]; bySupplier: { supplier: string; count: number; total: string; paid: string }[]; total: string };
type RetRep = { items: { returnNumber: number; saleNumber: number; date: string; product: string; quantity: number; refund: string; disposition: 'RESTOCKED' | 'QUARANTINED'; reason: string }[]; totalRefunds: string; count: number };
type Expense = { id: string; category: string; amount: string; date: string; note: string | null };

function CsvButton({ path, query, name }: { path: string; query: Record<string, string | number | undefined>; name: string }) {
  const { t } = useI18n();
  return <Button variant="outline" size="sm" onClick={() => downloadCsv(path, query, name).catch((e) => toast.error(errMsg(e, t.common.error)))}><Download className="size-4" />{t.common.exportCsv}</Button>;
}

function Section<T>({ q, children }: { q: { data?: T; error: unknown }; children: (d: T) => React.ReactNode }) {
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data) return <TableSkeleton />;
  return <>{children(q.data)}</>;
}

function Financial({ range }: { range: Range }) {
  const { t } = useI18n();
  const m = useMoney();
  const q = useQuery({ queryKey: ['reports', 'summary', range], queryFn: () => api<Summary>('/reports/summary', { query: range }) });
  return <Section q={q}>{(s) => <>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard label={t.reports.grossSales} value={m(s.grossSales)} hint={`${s.salesCount} ${t.reports.count}`} />
      <StatCard label={t.reports.discounts} value={m(s.discounts)} />
      <StatCard label={t.reports.refunds} value={m(s.refunds)} hint={`${s.returnsCount} ${t.reports.count}`} />
      <StatCard label={t.reports.netRevenue} value={m(s.netRevenue)} tone="success" />
      <StatCard label={t.reports.cogs} value={m(s.cogs)} />
      <StatCard label={t.reports.grossProfit} value={m(s.grossProfit)} hint={`${t.reports.grossMargin}: ${s.grossMarginPercent}%`} tone="success" />
      <StatCard label={t.reports.expensesTotal} value={m(s.expenses)} />
      <StatCard label={t.reports.netProfit} value={m(s.netProfitEstimate)} tone={Number(s.netProfitEstimate) < 0 ? 'danger' : 'default'} />
      <StatCard label={t.reports.stockLosses} value={m(s.stockLosses)} tone="warning" />
      <StatCard label={t.reports.averageSale} value={m(s.averageSale)} />
    </div>
    <p className="mt-4 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">{t.reports.formulas}</p>
  </>}</Section>;
}

function SalesReport({ range }: { range: Range }) {
  const { t, lang } = useI18n();
  const m = useMoney();
  const { can } = useAuth();
  const [groupBy, setGroupBy] = useState<'day' | 'week' | 'month'>('day');
  const q = useQuery({ queryKey: ['reports', 'sales', range, groupBy], queryFn: () => api<SeriesRow[]>('/reports/sales', { query: { ...range, groupBy } }) });
  const fin = can('reports.financial');
  return <>
    <div className="mb-3 flex items-center gap-2">
      <NativeSelect aria-label={t.reports.groupBy} className="w-32" value={groupBy} onChange={(e) => setGroupBy(e.target.value as typeof groupBy)}>
        <option value="day">{t.reports.day}</option><option value="week">{t.reports.week}</option><option value="month">{t.reports.month}</option>
      </NativeSelect>
      <CsvButton path="/reports/sales" query={{ ...range, groupBy }} name={`sales-${groupBy}.csv`} />
    </div>
    <Section q={q}>{(rows) => <>
      <Card className="mb-4"><CardContent className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows.map((r) => ({ ...r, revenue: Number(r.revenue), profit: Number(r.grossProfit ?? 0) }))}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
            <XAxis dataKey="period" tick={{ fontSize: 11 }} reversed={lang === 'ar'} tickLine={false} />
            <YAxis tick={{ fontSize: 11 }} orientation={lang === 'ar' ? 'right' : 'left'} width={60} />
            <Tooltip formatter={(v, n) => [m(Number(v)), n === 'profit' ? t.dashboard.profit : t.dashboard.revenue]} />
            <Bar dataKey="revenue" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
            {fin && <Bar dataKey="profit" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />}
          </BarChart>
        </ResponsiveContainer>
      </CardContent></Card>
      <Card className="gap-0 py-0"><Table>
        <TableHeader><TableRow><TableHead>{t.reports.period}</TableHead><TableHead>{t.reports.count}</TableHead><TableHead>{t.reports.discounts}</TableHead><TableHead>{t.dashboard.revenue}</TableHead>{fin && <><TableHead>{t.reports.cogs}</TableHead><TableHead>{t.reports.grossProfit}</TableHead></>}</TableRow></TableHeader>
        <TableBody>{rows.map((r) => (
          <TableRow key={r.period}><TableCell className="ltr-nums">{r.period}</TableCell><TableCell className="ltr-nums">{r.salesCount}</TableCell><TableCell><Money value={r.discount} /></TableCell><TableCell><Money value={r.revenue} /></TableCell>
            {fin && <><TableCell><Money value={r.cost} /></TableCell><TableCell><Money value={r.grossProfit} /></TableCell></>}</TableRow>
        ))}</TableBody>
      </Table></Card>
    </>}</Section>
  </>;
}

function ProductsReport({ range }: { range: Range }) {
  const { t, lang } = useI18n();
  const { can } = useAuth();
  const [order, setOrder] = useState<'quantity' | 'revenue'>('quantity');
  const q = useQuery({ queryKey: ['reports', 'products', range, order], queryFn: () => api<{ items: ProductRow[] }>('/reports/products', { query: { ...range, order } }) });
  const fin = can('reports.financial');
  return <>
    <div className="mb-3 flex items-center gap-2">
      <NativeSelect aria-label={t.common.filter} className="w-40" value={order} onChange={(e) => setOrder(e.target.value as typeof order)}>
        <option value="quantity">{t.reports.soldQty}</option><option value="revenue">{t.dashboard.revenue}</option>
      </NativeSelect>
      <CsvButton path="/reports/products" query={{ ...range, order }} name="product-performance.csv" />
      <span className="text-xs text-muted-foreground">{t.reports.lineNote}</span>
    </div>
    <Section q={q}>{(d) => !d.items.length ? <EmptyState /> : <Card className="gap-0 py-0"><Table>
      <TableHeader><TableRow><TableHead>{t.nav.products}</TableHead><TableHead>{t.reports.soldQty}</TableHead><TableHead>{t.reports.returnedQty}</TableHead><TableHead>{t.reports.netQty}</TableHead><TableHead>{t.dashboard.revenue}</TableHead>{fin && <TableHead>{t.reports.grossProfit}</TableHead>}</TableRow></TableHeader>
      <TableBody>{d.items.map((r) => (
        <TableRow key={r.productId}><TableCell>{productName(r, lang)}</TableCell><TableCell className="ltr-nums">{r.quantitySold}</TableCell><TableCell className="ltr-nums">{r.quantityReturned}</TableCell><TableCell className="ltr-nums font-medium">{r.netQuantity}</TableCell><TableCell><Money value={r.revenue} /></TableCell>{fin && <TableCell><Money value={r.grossProfit} /></TableCell>}</TableRow>
      ))}</TableBody>
    </Table></Card>}</Section>
  </>;
}

function LowStockReport() {
  const { t, lang } = useI18n();
  const q = useQuery({ queryKey: ['reports', 'low-stock'], queryFn: () => api<LowRow[]>('/reports/low-stock') });
  return <>
    <div className="mb-3"><CsvButton path="/reports/low-stock" query={{}} name="low-stock.csv" /></div>
    <Section q={q}>{(rows) => !rows.length ? <EmptyState /> : <Card className="gap-0 py-0"><Table>
      <TableHeader><TableRow><TableHead>{t.nav.products}</TableHead><TableHead>SKU</TableHead><TableHead>{t.products.minStock}</TableHead><TableHead>{t.products.stock}</TableHead><TableHead>{t.reports.shortage}</TableHead></TableRow></TableHeader>
      <TableBody>{rows.map((r) => <TableRow key={r.id}><TableCell>{productName(r, lang)}</TableCell><TableCell className="ltr-nums">{r.sku}</TableCell><TableCell className="ltr-nums">{r.minStockLevel}</TableCell><TableCell className="ltr-nums">{r.stock}</TableCell><TableCell className="ltr-nums font-semibold text-destructive">{r.shortage}</TableCell></TableRow>)}</TableBody>
    </Table></Card>}</Section>
  </>;
}

function ExpiryReport() {
  const { t, lang } = useI18n();
  const [days, setDays] = useState(90);
  const q = useQuery({ queryKey: ['reports', 'expiry', days], queryFn: () => api<ExpRow[]>('/reports/expiry', { query: { days } }) });
  return <>
    <div className="mb-3 flex gap-2">
      <NativeSelect aria-label={t.common.days} className="w-32" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[30, 60, 90, 180].map((d) => <option key={d} value={d}>{d} {t.common.days}</option>)}</NativeSelect>
      <CsvButton path="/reports/expiry" query={{ days }} name="expiry.csv" />
    </div>
    <Section q={q}>{(rows) => !rows.length ? <EmptyState /> : <Card className="gap-0 py-0"><Table>
      <TableHeader><TableRow><TableHead>{t.nav.products}</TableHead><TableHead>{t.inventory.batchNumber}</TableHead><TableHead>{t.inventory.expiryDate}</TableHead><TableHead>{t.common.days}</TableHead><TableHead>{t.common.quantity}</TableHead><TableHead className="text-end">{t.inventory.value}</TableHead></TableRow></TableHeader>
      <TableBody>{rows.map((r) => <TableRow key={r.batchId}><TableCell>{productName(r, lang)}</TableCell><TableCell className="ltr-nums">{r.batchNumber}</TableCell><TableCell>{day(r.expiryDate, lang)}</TableCell><TableCell className={`ltr-nums ${r.daysToExpiry <= 0 ? 'font-semibold text-destructive' : ''}`}>{r.daysToExpiry}</TableCell><TableCell className="ltr-nums">{r.quantity}</TableCell><TableCell className="text-end"><Money value={r.value} /></TableCell></TableRow>)}</TableBody>
    </Table></Card>}</Section>
  </>;
}

function PurchasesReport({ range }: { range: Range }) {
  const { t, lang } = useI18n();
  const q = useQuery({ queryKey: ['reports', 'purchases', range], queryFn: () => api<PurchRep>('/reports/purchases', { query: range }) });
  return <>
    <div className="mb-3"><CsvButton path="/reports/purchases" query={range} name="purchases.csv" /></div>
    <Section q={q}>{(d) => <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <Card className="gap-0 py-0"><Table>
        <TableHeader><TableRow><TableHead>{t.purchases.number}</TableHead><TableHead>{t.nav.suppliers}</TableHead><TableHead>{t.common.date}</TableHead><TableHead>{t.purchases.paidAmount}</TableHead><TableHead className="text-end">{t.common.total}</TableHead></TableRow></TableHeader>
        <TableBody>{d.items.map((p) => <TableRow key={p.id}><TableCell className="ltr-nums">#{p.number}</TableCell><TableCell>{p.supplier}</TableCell><TableCell>{date(p.purchaseDate, lang)}</TableCell><TableCell><Money value={p.paidAmount} /></TableCell><TableCell className="text-end"><Money value={p.total} /></TableCell></TableRow>)}</TableBody>
      </Table></Card>
      <Card><CardContent className="space-y-2 text-sm">
        <p className="font-semibold">{t.reports.bySupplier}</p>
        {d.bySupplier.map((s) => <div key={s.supplier} className="flex justify-between"><span>{s.supplier} <span className="text-muted-foreground ltr-nums">({s.count})</span></span><Money value={s.total} /></div>)}
        <div className="flex justify-between border-t pt-2 font-semibold"><span>{t.common.total}</span><Money value={d.total} /></div>
      </CardContent></Card>
    </div>}</Section>
  </>;
}

function ReturnsReport({ range }: { range: Range }) {
  const { t, lang } = useI18n();
  const q = useQuery({ queryKey: ['reports', 'returns', range], queryFn: () => api<RetRep>('/reports/returns', { query: range }) });
  return <>
    <div className="mb-3"><CsvButton path="/reports/returns" query={range} name="returns.csv" /></div>
    <Section q={q}>{(d) => !d.items.length ? <EmptyState /> : <Card className="gap-0 py-0"><Table>
      <TableHeader><TableRow><TableHead>{t.returns.number}</TableHead><TableHead>{t.returns.sale}</TableHead><TableHead>{t.common.date}</TableHead><TableHead>{t.nav.products}</TableHead><TableHead>{t.common.quantity}</TableHead><TableHead>{t.returns.disposition}</TableHead><TableHead className="text-end">{t.returns.refund}</TableHead></TableRow></TableHeader>
      <TableBody>{d.items.map((r, i) => <TableRow key={i}><TableCell className="ltr-nums">#{r.returnNumber}</TableCell><TableCell className="ltr-nums">#{r.saleNumber}</TableCell><TableCell>{date(r.date, lang)}</TableCell><TableCell>{r.product}</TableCell><TableCell className="ltr-nums">{r.quantity}</TableCell><TableCell>{t.returns[r.disposition]}</TableCell><TableCell className="text-end"><Money value={r.refund} /></TableCell></TableRow>)}</TableBody>
    </Table><div className="flex justify-between border-t p-3 text-sm font-semibold"><span>{t.reports.refunds}</span><Money value={d.totalRefunds} /></div></Card>}</Section>
  </>;
}

function Expenses({ range }: { range: Range }) {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const [v, setV] = useState({ category: '', amount: '', date: today(), note: '' });
  const q = useQuery({ queryKey: ['expenses', range], queryFn: () => api<Expense[]>('/expenses', { query: range }) });
  const done = () => { qc.invalidateQueries({ queryKey: ['expenses'] }); qc.invalidateQueries({ queryKey: ['reports'] }); };
  const add = useMutation({
    mutationFn: () => api('/expenses', { body: { category: v.category.trim(), amount: Number(v.amount), date: v.date, note: v.note || undefined } }),
    onSuccess: () => { toast.success(t.common.saved); setV({ ...v, category: '', amount: '', note: '' }); done(); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const del = useMutation({ mutationFn: (id: string) => api(`/expenses/${id}`, { method: 'DELETE' }), onSuccess: done, onError: (e) => toast.error(errMsg(e, t.common.error)) });
  const ok = v.category.trim().length >= 2 && isMoney(v.amount) && Number(v.amount) > 0 && !!v.date;
  return <div className="space-y-4">
    <Can perm="expenses.manage"><Card><CardContent>
      <form className="grid items-end gap-3 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); if (ok) add.mutate(); }}>
        <Field label={t.reports.expenseCategory} htmlFor="ec"><Input id="ec" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} /></Field>
        <Field label={t.suppliers.amount} htmlFor="ea"><Input id="ea" dir="ltr" inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
        <Field label={t.common.date} htmlFor="ed"><Input id="ed" type="date" dir="ltr" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
        <Field label={t.common.notes} htmlFor="en"><Input id="en" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
        <Button type="submit" disabled={!ok || add.isPending}>{t.reports.addExpense}</Button>
      </form>
    </CardContent></Card></Can>
    <Section q={q}>{(rows) => !rows.length ? <EmptyState /> : <Card className="gap-0 py-0"><Table>
      <TableHeader><TableRow><TableHead>{t.common.date}</TableHead><TableHead>{t.reports.expenseCategory}</TableHead><TableHead>{t.common.notes}</TableHead><TableHead className="text-end">{t.suppliers.amount}</TableHead><TableHead className="w-12" /></TableRow></TableHeader>
      <TableBody>{rows.map((e) => <TableRow key={e.id}><TableCell>{day(e.date, lang)}</TableCell><TableCell>{e.category}</TableCell><TableCell className="text-muted-foreground">{e.note ?? '—'}</TableCell><TableCell className="text-end"><Money value={e.amount} /></TableCell>
        <TableCell><Can perm="expenses.manage"><ConfirmButton variant="ghost" size="icon" destructive title={t.common.delete} description={`${e.category} · ${e.amount}`} onConfirm={() => del.mutate(e.id)}><Trash2 className="size-4" /></ConfirmButton></Can></TableCell></TableRow>)}</TableBody>
    </Table></Card>}</Section>
  </div>;
}

export default function ReportsPage() {
  const { t } = useI18n();
  const { can } = useAuth();
  const [range, setRange] = useState<Range>({ from: daysAgo(29), to: today() });
  const fin = can('reports.financial');
  return (
    <RequirePermission perm="reports.view">
      <PageHeader title={t.reports.title} actions={<div className="flex items-center gap-2">
        <Input aria-label={t.common.from} type="date" dir="ltr" className="w-40" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} />
        <Input aria-label={t.common.to} type="date" dir="ltr" className="w-40" value={range.to} min={range.from} max={today()} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} />
      </div>} />
      <Tabs defaultValue={fin ? 'financial' : 'sales'}>
        <TabsList className="mb-4 h-auto flex-wrap">
          {fin && <TabsTrigger value="financial">{t.reports.financial}</TabsTrigger>}
          <TabsTrigger value="sales">{t.reports.sales}</TabsTrigger>
          <TabsTrigger value="products">{t.reports.products}</TabsTrigger>
          <TabsTrigger value="low">{t.reports.lowStock}</TabsTrigger>
          <TabsTrigger value="expiry">{t.reports.expiry}</TabsTrigger>
          {can('purchases.view') && <TabsTrigger value="purchases">{t.reports.purchases}</TabsTrigger>}
          <TabsTrigger value="returns">{t.reports.returns}</TabsTrigger>
          {fin && <TabsTrigger value="expenses">{t.reports.expenses}</TabsTrigger>}
        </TabsList>
        {fin && <TabsContent value="financial"><Financial range={range} /></TabsContent>}
        <TabsContent value="sales"><SalesReport range={range} /></TabsContent>
        <TabsContent value="products"><ProductsReport range={range} /></TabsContent>
        <TabsContent value="low"><LowStockReport /></TabsContent>
        <TabsContent value="expiry"><ExpiryReport /></TabsContent>
        {can('purchases.view') && <TabsContent value="purchases"><PurchasesReport range={range} /></TabsContent>}
        <TabsContent value="returns"><ReturnsReport range={range} /></TabsContent>
        {fin && <TabsContent value="expenses"><Expenses range={range} /></TabsContent>}
      </Tabs>
    </RequirePermission>
  );
}
