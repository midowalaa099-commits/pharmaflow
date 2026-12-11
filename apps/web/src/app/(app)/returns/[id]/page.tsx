'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ErrorState, Money, PageHeader, RequirePermission, TableSkeleton, productName } from '@/components/app';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { SaleReturn } from '@/lib/types';

export default function ReturnPage() {
  const { id } = useParams<{ id: string }>();
  const { t, lang } = useI18n();
  const q = useQuery({ queryKey: ['returns', id], queryFn: () => api<SaleReturn>(`/returns/${id}`) });
  const r = q.data;
  if (q.error) return <ErrorState error={q.error} />;
  if (!r) return <TableSkeleton />;
  return (
    <RequirePermission perm="returns.view">
      <PageHeader title={`${t.returns.number} #${r.number}`} description={dateTime(r.createdAt, lang)} />
      <Card className="mb-4"><CardContent className="grid gap-2 text-sm sm:grid-cols-3">
        <div><span className="text-muted-foreground">{t.returns.sale}: </span>{r.sale && <Link className="text-primary hover:underline ltr-nums" href={`/sales/${r.sale.id}`}>#{r.sale.number}</Link>}</div>
        <div><span className="text-muted-foreground">{t.returns.refundMethod}: </span>{t.pos.methods[r.refundMethod]}</div>
        <div><span className="text-muted-foreground">{t.returns.refund}: </span><Money value={r.refundAmount} className="font-semibold" /></div>
        <div className="sm:col-span-3"><span className="text-muted-foreground">{t.common.reason}: </span>{r.reason}</div>
      </CardContent></Card>
      <Card className="gap-0 py-0"><Table>
        <TableHeader><TableRow><TableHead>{t.nav.products}</TableHead><TableHead>{t.pos.batch}</TableHead><TableHead>{t.common.quantity}</TableHead><TableHead>{t.returns.disposition}</TableHead><TableHead className="text-end">{t.returns.refund}</TableHead></TableRow></TableHeader>
        <TableBody>{r.items.map((i) => (
          <TableRow key={i.id}>
            <TableCell>{i.saleItem ? productName(i.saleItem, lang) : '—'}</TableCell>
            <TableCell className="ltr-nums">{i.saleItem?.batchNumber}</TableCell>
            <TableCell className="ltr-nums">{i.quantity}</TableCell>
            <TableCell><Badge variant={i.disposition === 'RESTOCKED' ? 'default' : 'secondary'}>{t.returns[i.disposition]}</Badge>{i.note && <span className="ms-2 text-xs text-muted-foreground">{i.note}</span>}</TableCell>
            <TableCell className="text-end"><Money value={i.refundAmount} /></TableCell>
          </TableRow>
        ))}</TableBody>
      </Table></Card>
    </RequirePermission>
  );
}
