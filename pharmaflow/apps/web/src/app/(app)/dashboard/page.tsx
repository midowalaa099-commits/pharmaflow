'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarX2, Coins, Package, Receipt, TrendingUp, CalendarClock } from 'lucide-react';
import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ErrorState, Money, PageHeader, productName, RequirePermission, StatCard, useMoney } from '@/components/app';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dateTime, num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {!d ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24" />) : (
              <>
                <StatCard label={t.dashboard.todaySales} value={m(d.todaySales)} icon={Coins} />
                <StatCard label={t.dashboard.salesCount} value={num(d.todaySalesCount, lang)} icon={Receipt} />
                <StatCard label={t.dashboard.grossProfit} value={d.todayGrossProfit === null ? t.dashboard.hidden : m(d.todayGrossProfit)} icon={TrendingUp} tone="success" hint={t.dashboard.profitNote} />
                <StatCard label={t.dashboard.totalProducts} value={num(d.totalProducts, lang)} icon={Package} />
                <Link href="/products?lowStock=1"><StatCard label={t.dashboard.lowStock} value={num(d.lowStockCount, lang)} icon={AlertTriangle} tone={d.lowStockCount ? 'warning' : 'default'} /></Link>
                <Link href="/expiry"><StatCard label={t.dashboard.nearExpiry} value={num(d.nearExpiryBatches, lang)} icon={CalendarClock} tone={d.nearExpiryBatches ? 'warning' : 'default'} /></Link>
                <Link href="/expiry"><StatCard label={t.dashboard.expired} value={num(d.expiredBatches, lang)} icon={CalendarX2} tone={d.expiredBatches ? 'danger' : 'default'} /></Link>
              </>
            )}
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader><CardTitle className="text-base">{t.dashboard.salesChart}</CardTitle></CardHeader>
              <CardContent className="h-72">
                {!d ? <Skeleton className="h-full" /> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={d.salesChart.map((x) => ({ ...x, revenue: Number(x.revenue), label: x.period.slice(5) }))} margin={{ left: 8, right: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} reversed={lang === 'ar'} tickLine={false} />
                      <YAxis tick={{ fontSize: 11 }} orientation={lang === 'ar' ? 'right' : 'left'} width={56} tickLine={false} axisLine={false} />
                      <Tooltip formatter={(v) => [m(Number(v)), t.dashboard.revenue]} labelFormatter={(l) => String(l)} />
                      <Bar dataKey="revenue" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-base">{t.dashboard.topProducts}</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {!d ? <Skeleton className="h-48" /> : d.topProducts.length === 0 ? <p className="text-sm text-muted-foreground">{t.common.noData}</p> : d.topProducts.map((p, i) => (
                  <div key={p.productId} className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2"><span className="flex size-6 shrink-0 items-center justify-center rounded bg-muted text-xs">{i + 1}</span><span className="truncate">{productName(p, lang)}</span></span>
                    <span className="shrink-0 text-muted-foreground ltr-nums">{num(p.netQuantity, lang)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
          <Card className="mt-4">
            <CardHeader><CardTitle className="text-base">{t.dashboard.recentSales}</CardTitle></CardHeader>
            <CardContent className="px-0">
              <Table>
                <TableHeader><TableRow><TableHead>{t.sales.number}</TableHead><TableHead>{t.common.date}</TableHead><TableHead>{t.sales.cashier}</TableHead><TableHead className="text-end">{t.common.total}</TableHead></TableRow></TableHeader>
                <TableBody>
                  {d?.recentSales.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell><Link className="text-primary hover:underline ltr-nums" href={`/sales/${s.id}`}>#{s.number}</Link></TableCell>
                      <TableCell>{dateTime(s.createdAt, lang)}</TableCell>
                      <TableCell>{s.cashier.name}</TableCell>
                      <TableCell className="text-end"><Money value={s.total} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </RequirePermission>
  );
}
