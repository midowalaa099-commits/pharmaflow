'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Pencil, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { toast } from 'sonner';
import { BatchStatus, Can, ConfirmButton, ErrorState, Money, PageHeader, RequirePermission, TableSkeleton, errMsg, productName } from '@/components/app';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { day, num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Product } from '@/lib/types';

export default function ProductDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['products', id], queryFn: () => api<Product>(`/products/${id}`) });
  const toggle = useMutation({
    mutationFn: (archive: boolean) => api(`/products/${id}/${archive ? 'archive' : 'restore'}`, { method: 'POST' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['products'] }); toast.success(t.common.saved); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const p = q.data;
  const today = new Date(new Date().toLocaleDateString('en-CA') + 'T00:00:00Z').getTime();
  const margin = p && Number(p.sellingPrice) > 0 ? ((Number(p.sellingPrice) - Number(p.purchasePrice)) / Number(p.sellingPrice)) * 100 : 0;
  const rows: [string, React.ReactNode][] = p ? [
    [t.products.nameAr, p.nameAr], [t.products.nameEn, p.nameEn ?? '—'], [t.products.sku, <span key="s" className="ltr-nums">{p.sku}</span>], [t.products.barcode, <span key="b" className="ltr-nums">{p.barcode ?? '—'}</span>],
    [t.products.category, p.category ? (lang === 'en' && p.category.nameEn ? p.category.nameEn : p.category.nameAr) : '—'], [t.products.manufacturer, p.manufacturer ?? '—'],
    [t.products.dosageForm, p.dosageForm ?? '—'], [t.products.strength, p.strength ?? '—'], [t.products.packSize, p.packSize ?? '—'], [t.products.unit, p.unit],
    [t.products.purchasePrice, <Money key="pp" value={p.purchasePrice} />], [t.products.sellingPrice, <Money key="sp" value={p.sellingPrice} />],
    [t.products.margin, <span key="m" className="ltr-nums">{margin.toFixed(1)}%</span>], [t.products.minStock, num(p.minStockLevel, lang)],
  ] : [];
  return (
    <RequirePermission perm="products.view">
      {q.error ? <ErrorState error={q.error} /> : !p ? <TableSkeleton /> : (
        <>
          <PageHeader title={productName(p, lang)} description={p.description ?? undefined} actions={
            <Can perm="products.manage">
              <Button variant="outline" size="sm" asChild><Link href={`/products/${id}/edit`}><Pencil className="size-4" />{t.common.edit}</Link></Button>
              {p.archivedAt
                ? <Button variant="outline" size="sm" onClick={() => toggle.mutate(false)}><RotateCcw className="size-4" />{t.products.restore}</Button>
                : <ConfirmButton title={t.products.archive} description={t.products.archiveConfirm} onConfirm={() => toggle.mutate(true)} destructive><Archive className="size-4" />{t.products.archive}</ConfirmButton>}
            </Can>
          } />
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader><CardTitle className="flex items-center justify-between text-base">{t.common.details}
                {p.archivedAt ? <Badge variant="secondary">{t.common.archived}</Badge> : p.isActive ? <Badge className="bg-emerald-100 text-emerald-800">{t.common.active}</Badge> : <Badge variant="outline">{t.common.inactive}</Badge>}
              </CardTitle></CardHeader>
              <CardContent>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                  {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>)}
                </dl>
              </CardContent>
            </Card>
            <Card className="lg:col-span-2 gap-0">
              <CardHeader className="pb-4"><CardTitle className="flex flex-wrap items-center gap-4 text-base">{t.products.batches}
                <span className="text-sm font-normal text-muted-foreground">{t.products.stock}: <b className="text-foreground ltr-nums">{num(p.stock, lang)}</b></span>
                {p.expiredStock > 0 && <span className="text-sm font-normal text-destructive">{t.products.expiredStock}: <b className="ltr-nums">{num(p.expiredStock, lang)}</b></span>}
              </CardTitle></CardHeader>
              <CardContent className="overflow-x-auto px-0">
                <Table>
                  <TableHeader><TableRow><TableHead>{t.inventory.batchNumber}</TableHead><TableHead>{t.inventory.expiryDate}</TableHead><TableHead className="text-end">{t.common.quantity}</TableHead><TableHead className="text-end">{t.inventory.unitCost}</TableHead><TableHead>{t.inventory.supplier}</TableHead><TableHead>{t.common.status}</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {p.batches?.map((b) => (
                      <TableRow key={b.id}>
                        <TableCell className="ltr-nums">{b.batchNumber}</TableCell>
                        <TableCell>{day(b.expiryDate, lang)}</TableCell>
                        <TableCell className="text-end ltr-nums">{num(b.quantity, lang)}</TableCell>
                        <TableCell className="text-end"><Money value={b.unitCost} /></TableCell>
                        <TableCell>{b.supplier?.name ?? '—'}</TableCell>
                        <TableCell><BatchStatus daysToExpiry={Math.round((new Date(b.expiryDate).getTime() - today) / 86400_000)} isActive={b.isActive} quantity={b.quantity} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {!p.batches?.length && <p className="p-4 text-sm text-muted-foreground">{t.common.noData}</p>}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </RequirePermission>
  );
}
