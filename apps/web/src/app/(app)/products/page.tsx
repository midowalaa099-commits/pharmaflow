'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Upload } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Can, EmptyState, ErrorState, Money, NativeSelect, PageHeader, Pagination, RequirePermission, SearchInput, TableSkeleton, errMsg, productName } from '@/components/app';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError, apiRaw } from '@/lib/api';
import { num } from '@/lib/format';
import { fmt, useI18n } from '@/lib/i18n';
import type { Category, Paged, Product } from '@/lib/types';

function ProductsList() {
  const { t, lang } = useI18n();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState('active');
  const [lowStock, setLowStock] = useState(params.get('lowStock') === '1');
  const [page, setPage] = useState(1);
  const fileRef = useRef<HTMLInputElement>(null);
  const onSearch = useCallback((v: string) => { setSearch(v); setPage(1); }, []);
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/categories') });
  const q = useQuery({
    queryKey: ['products', { search, categoryId, status, lowStock, page }],
    queryFn: () => api<Paged<Product>>('/products', { query: { search, categoryId, status, lowStock: lowStock || undefined, page, pageSize: 20 } }),
    placeholderData: (prev) => prev,
  });
  const importCsv = useMutation({
    mutationFn: (file: File) => { const fd = new FormData(); fd.append('file', file); return api<{ created: number; updated: number }>('/products/import', { body: fd }); },
    onSuccess: (r) => { toast.success(fmt(t.products.importDone, r)); qc.invalidateQueries({ queryKey: ['products'] }); },
    onError: (e) => {
      const rows = e instanceof ApiError ? (e.body as { errors?: { row: number; message: string }[] })?.errors : undefined;
      toast.error(rows?.length ? rows.slice(0, 5).map((r) => `#${r.row}: ${r.message}`).join('\n') : errMsg(e, t.common.error));
    },
  });
  const exportCsv = async () => {
    const res = await apiRaw('/products/export');
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await res.blob()), download: 'products.csv' });
    a.click();
  };

  return (
    <>
      <PageHeader title={t.products.title} actions={<>
        <Button variant="outline" size="sm" onClick={exportCsv}><Download className="size-4" />{t.common.exportCsv}</Button>
        <Can perm="products.manage">
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv.mutate(f); e.target.value = ''; }} />
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={importCsv.isPending} title={t.products.importHelp}><Upload className="size-4" />{t.common.importCsv}</Button>
          <Button size="sm" asChild><Link href="/products/new"><Plus className="size-4" />{t.products.new}</Link></Button>
        </Can>
      </>} />
      <Card className="gap-0 py-0">
        <div className="flex flex-col gap-2 border-b p-3 sm:flex-row sm:items-center">
          <SearchInput value={search} onChange={onSearch} placeholder={t.products.searchPlaceholder} className="sm:max-w-xs sm:flex-1" />
          <NativeSelect className="sm:w-44" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }} aria-label={t.products.category}>
            <option value="">{t.common.all} — {t.products.category}</option>
            {cats.data?.map((c) => <option key={c.id} value={c.id}>{lang === 'en' && c.nameEn ? c.nameEn : c.nameAr}</option>)}
          </NativeSelect>
          <NativeSelect className="sm:w-36" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label={t.common.status}>
            <option value="active">{t.common.active}</option><option value="inactive">{t.common.inactive}</option><option value="archived">{t.common.archived}</option><option value="all">{t.common.all}</option>
          </NativeSelect>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={lowStock} onChange={(e) => { setLowStock(e.target.checked); setPage(1); }} />{t.products.lowStockOnly}</label>
        </div>
        {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <TableSkeleton /> : q.data.items.length === 0 ? (
          <EmptyState title={t.products.empty} hint={t.products.emptyHint} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>{t.common.name}</TableHead><TableHead>{t.products.sku}</TableHead><TableHead className="hidden md:table-cell">{t.products.category}</TableHead>
                  <TableHead className="text-end">{t.products.sellingPrice}</TableHead><TableHead className="text-end">{t.products.stock}</TableHead><TableHead>{t.common.status}</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {q.data.items.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell><Link href={`/products/${p.id}`} className="font-medium hover:text-primary hover:underline">{productName(p, lang)}</Link>
                        {p.strength && <span className="ms-1 text-xs text-muted-foreground">{p.strength}</span>}</TableCell>
                      <TableCell className="ltr-nums text-muted-foreground">{p.sku}</TableCell>
                      <TableCell className="hidden md:table-cell">{p.category ? (lang === 'en' && p.category.nameEn ? p.category.nameEn : p.category.nameAr) : '—'}</TableCell>
                      <TableCell className="text-end"><Money value={p.sellingPrice} /></TableCell>
                      <TableCell className="text-end">
                        <span className={p.stock <= p.minStockLevel ? 'font-semibold text-amber-700 ltr-nums' : 'ltr-nums'}>{num(p.stock, lang)}</span>
                      </TableCell>
                      <TableCell>{p.archivedAt ? <Badge variant="secondary">{t.common.archived}</Badge> : p.isActive ? <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">{t.common.active}</Badge> : <Badge variant="outline">{t.common.inactive}</Badge>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}

export default function ProductsPage() {
  return <RequirePermission perm="products.view"><Suspense><ProductsList /></Suspense></RequirePermission>;
}
