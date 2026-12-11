'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Boxes, PackageX, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { EmptyState, ErrorState, Money, PageHeader, Pagination, RequirePermission, SearchInput, StatCard, TableSkeleton, productName, useMoney } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Paged, Product } from '@/lib/types';

interface Overview { sellableValue: string; unsellableValue: string; sellableUnits: number; unsellableUnits: number; lowStockCount: number }

export default function InventoryPage() {
  const { t, lang } = useI18n();
  const m = useMoney();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const onSearch = useCallback((v: string) => { setSearch(v); setPage(1); }, []);
  const ov = useQuery({ queryKey: ['inventory', 'overview'], queryFn: () => api<Overview>('/inventory/overview') });
  const q = useQuery({ queryKey: ['products', 'stock', search, page], queryFn: () => api<Paged<Product>>('/products', { query: { search, page, pageSize: 25 } }), placeholderData: (p) => p });
  return (
    <RequirePermission perm="inventory.view">
      <PageHeader title={t.inventory.title} description={t.inventory.valuationNote} actions={<>
        <Button variant="outline" size="sm" asChild><Link href="/inventory/batches">{t.nav.batches}</Link></Button>
        <Button variant="outline" size="sm" asChild><Link href="/inventory/movements">{t.nav.movements}</Link></Button>
      </>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {!ov.data ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />) : <>
          <StatCard label={t.inventory.sellableValue} value={m(ov.data.sellableValue)} icon={Wallet} />
          <StatCard label={t.inventory.sellableUnits} value={num(ov.data.sellableUnits, lang)} icon={Boxes} />
          <StatCard label={t.inventory.unsellableValue} value={m(ov.data.unsellableValue)} icon={PackageX} tone={Number(ov.data.unsellableValue) > 0 ? 'danger' : 'default'} hint={`${num(ov.data.unsellableUnits, lang)} ${t.common.units}`} />
          <Link href="/products?lowStock=1"><StatCard label={t.inventory.lowStockCount} value={num(ov.data.lowStockCount, lang)} icon={AlertTriangle} tone={ov.data.lowStockCount ? 'warning' : 'default'} /></Link>
        </>}
      </div>
      <Card className="gap-0 py-0">
        <div className="border-b p-3"><SearchInput value={search} onChange={onSearch} placeholder={t.products.searchPlaceholder} className="sm:max-w-xs" /></div>
        {q.error ? <ErrorState error={q.error} /> : !q.data ? <TableSkeleton /> : !q.data.items.length ? <EmptyState /> : <>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>{t.common.name}</TableHead><TableHead className="text-end">{t.products.stock}</TableHead><TableHead className="text-end">{t.products.minStock}</TableHead><TableHead className="text-end">{t.products.expiredStock}</TableHead><TableHead className="text-end">{t.products.purchasePrice}</TableHead></TableRow></TableHeader>
              <TableBody>
                {q.data.items.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell><Link className="hover:text-primary hover:underline" href={`/products/${p.id}`}>{productName(p, lang)}</Link></TableCell>
                    <TableCell className={`text-end ltr-nums ${p.stock <= p.minStockLevel ? 'font-semibold text-amber-700' : ''}`}>{num(p.stock, lang)}</TableCell>
                    <TableCell className="text-end ltr-nums text-muted-foreground">{num(p.minStockLevel, lang)}</TableCell>
                    <TableCell className={`text-end ltr-nums ${p.expiredStock ? 'text-destructive' : 'text-muted-foreground'}`}>{num(p.expiredStock, lang)}</TableCell>
                    <TableCell className="text-end"><Money value={p.purchasePrice} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>}
      </Card>
    </RequirePermission>
  );
}
