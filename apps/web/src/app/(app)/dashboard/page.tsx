'use client';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Coins, Receipt, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ErrorState, Money, PageHeader, productName, RequirePermission, StatCard, useMoney } from '@/components/app';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dateTime, num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useCountUp } from '@/lib/fx';
import { cn } from '@/lib/utils';

interface Dashboard {
  todaySales: string; todaySalesCount: number; todayGrossProfit: string | null; totalProducts: number; lowStockCount: number; nearExpiryBatches: number; expiredBatches: number;
  recentSales: { id: string; number: number; total: string; createdAt: string; cashier: { name: string } }[];
  topProducts: { productId: string; nameAr: string; nameEn: string | null; netQuantity: number; revenue: string }[];
  salesChart: { period: string; revenue: string; salesCount: number }[];
}

export default function DashboardPage() {
  const { t, lang } = useI18n();
  const m = useMoney();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/dashboard'), refetchInterval: 60_000 });
  const d = q.data;
  return (
    <RequirePermission perm="dashboard.view">
      <PageHeader title={t.nav.dashboard} />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <>
          <section aria-labelledby="today-h">
            <h2 id="today-h" className="mb-3 text-sm font-medium text-muted-foreground">{t.dashboard.today}</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {!d ? Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28" />) : (
                <>
                  <StatCard label={t.dashboard.todaySales} value={m(d.todaySales)} icon={Coins} />
                  <StatCard label={t.dashboard.salesCount} value={num(d.todaySalesCount, lang)} icon={Receipt} />
                  <StatCard label={t.dashboard.grossProfit} value={d.todayGrossProfit === null ? t.dashboard.hidden : m(d.todayGrossProfit)} icon={TrendingUp} tone="success" hint={t.dashboard.profitNote} />
                </>
              )}
            </div>
          </section>
          <div className="mt-6 grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
            <Card className="lg:col-span-2">
              <CardHeader><CardTitle className="text-base">{t.dashboard.salesChart}</CardTitle></CardHeader>
              <CardContent className="h-72">
                {!d ? <Skeleton className="h-full" /> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={d.salesChart.map((x) => ({ ...x, revenue: Number(x.revenue), label: x.period.slice(5) }))} margin={{ left: 8, right: 8 }}>
                      <defs>
                        <linearGradient id="bar-glow" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.15} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="var(--border)" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} reversed={lang === 'ar'} tickLine={false} axisLine={{ stroke: 'var(--border)' }} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} orientation={lang === 'ar' ? 'right' : 'left'} width={56} tickLine={false} axisLine={false} />
                      <Tooltip cursor={{ fill: 'var(--accent)', opacity: 0.6 }} formatter={(v) => [m(Number(v)), t.dashboard.revenue]} labelFormatter={(l) => String(l)}
                        contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 10, boxShadow: '0 0 30px -10px var(--primary)' }}
                        labelStyle={{ color: 'var(--muted-foreground)' }} itemStyle={{ color: 'var(--foreground)' }} />
                      <Bar dataKey="revenue" fill="url(#bar-glow)" radius={[4, 4, 0, 0]} maxBarSize={28} style={{ filter: 'drop-shadow(0 0 6px color-mix(in oklab, var(--chart-1) 45%, transparent))' }} animationDuration={1100} animationEasing="ease-out" />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
            <Card className="gap-3">
              <CardHeader><CardTitle className="text-base">{t.dashboard.shelf}</CardTitle></CardHeader>
              <CardContent className="px-2">
                {!d ? <Skeleton className="mx-3 h-48" /> : (
                  <ul className="divide-y">
                    <ShelfRow href="/products?lowStock=1" label={t.dashboard.lowStock} value={d.lowStockCount} tone="warning" />
                    <ShelfRow href="/expiry" label={t.dashboard.nearExpiry} value={d.nearExpiryBatches} tone="warning" />
                    <ShelfRow href="/expiry" label={t.dashboard.expired} value={d.expiredBatches} tone="danger" />
                    <ShelfRow href="/products" label={t.dashboard.totalProducts} value={d.totalProducts} />
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
          <Card className="lg:col-span-2">
            <CardHeader><CardTitle className="text-base">{t.dashboard.recentSales}</CardTitle></CardHeader>
            <CardContent className="px-0">
              <Table>
                <TableHeader><TableRow><TableHead>{t.sales.number}</TableHead><TableHead>{t.common.date}</TableHead><TableHead>{t.sales.cashier}</TableHead><TableHead className="text-end">{t.common.total}</TableHead></TableRow></TableHeader>
                <TableBody>
                  {d?.recentSales.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell><Link className="font-medium text-primary underline-offset-4 hover:underline ltr-nums" href={`/sales/${s.id}`}>#{s.number}</Link></TableCell>
                      <TableCell>{dateTime(s.createdAt, lang)}</TableCell>
                      <TableCell>{s.cashier.name}</TableCell>
                      <TableCell className="text-end"><Money value={s.total} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">{t.dashboard.topProducts}</CardTitle></CardHeader>
            <CardContent>
              {!d ? <Skeleton className="h-48" /> : d.topProducts.length === 0 ? <p className="text-sm text-muted-foreground">{t.common.noData}</p> : (
                <ol className="space-y-3">
                  {d.topProducts.map((p, i) => (
                    <li key={p.productId} className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="flex min-w-0 items-baseline gap-2.5"><span className="w-4 shrink-0 text-end text-xs text-muted-foreground ltr-nums">{i + 1}</span><span className="truncate">{productName(p, lang)}</span></span>
                      <span className="shrink-0 font-medium ltr-nums">{num(p.netQuantity, lang)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
          </div>
        </>
      )}
    </RequirePermission>
  );
}

/** One line of the stock-health list: the figure turns amber or red only when there is something to act on. */
function ShelfRow({ href, label, value, tone }: { href: string; label: string; value: number; tone?: 'warning' | 'danger' }) {
  const { lang, dir } = useI18n();
  const Chevron = dir === 'rtl' ? ChevronLeft : ChevronRight;
  const alert = tone && value > 0;
  const shown = useCountUp(value);
  return (
    <li>
      <Link href={href} className="group flex items-center gap-3 rounded-md px-3 py-3 text-sm hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring">
        <span className={cn('size-2 shrink-0 rounded-full', !alert ? 'bg-border' : tone === 'danger' ? 'animate-pulse bg-destructive shadow-[0_0_10px_var(--destructive)]' : 'bg-warning shadow-[0_0_10px_var(--warning)]')} aria-hidden="true" />
        <span className="min-w-0 flex-1">{label}</span>
        <span className={cn('text-xl font-semibold ltr-nums', !alert ? 'text-foreground' : tone === 'danger' ? 'text-destructive fx-glow-text' : 'text-warning fx-glow-text')}>{num(shown, lang)}</span>
        <Chevron className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
      </Link>
    </li>
  );
}
