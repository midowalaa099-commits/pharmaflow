'use client';
import { useQuery } from '@tanstack/react-query';
import { Printer, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect } from 'react';
import { Can, ErrorState, Money, PageHeader, RequirePermission, TableSkeleton, productName } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dateTime, day } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Sale } from '@/lib/types';

export default function SalePage() {
  const { id } = useParams<{ id: string }>();
  const { t, lang } = useI18n();
  const q = useQuery({ queryKey: ['sales', id], queryFn: () => api<Sale>(`/sales/${id}`) });
  const s = q.data;
  useEffect(() => {
    if (s && new URLSearchParams(window.location.search).get('print') === '1') setTimeout(() => window.print(), 300);
  }, [s]);
  if (q.error) return <ErrorState error={q.error} />;
  if (!s) return <TableSkeleton />;
  const returnable = s.items?.some((i) => i.returnedQuantity < i.quantity);
  return (
    <RequirePermission perm="sales.view">
      <div className="no-print">
        <PageHeader title={`${t.sales.invoice} #${s.number}`} actions={<>
          <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="size-4" />{t.common.print}</Button>
          {returnable && <Can perm="returns.create"><Button size="sm" asChild><Link href={`/returns/new?saleId=${s.id}`}><Undo2 className="size-4" />{t.sales.createReturn}</Link></Button></Can>}
        </>} />
      </div>
      <Card className="print-area mx-auto max-w-3xl">
        <CardContent className="space-y-4">
          <div className="flex flex-wrap justify-between gap-2 border-b pb-3">
            <div>
              <p className="text-lg font-bold">{lang === 'en' && s.pharmacy?.nameEn ? s.pharmacy.nameEn : s.pharmacy?.name}</p>
              <p className="text-sm text-muted-foreground">{[s.pharmacy?.address, s.pharmacy?.phone].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="text-sm sm:text-end">
              <p className="font-semibold">{t.sales.invoiceTitle} #<span className="ltr-nums">{s.number}</span></p>
              <p>{dateTime(s.createdAt, lang)}</p>
              <p>{t.sales.cashier}: {s.cashier.name}</p>
              {s.customerName && <p>{t.sales.customer}: {s.customerName}</p>}
            </div>
          </div>
          <Table>
            <TableHeader><TableRow><TableHead>{t.nav.products}</TableHead><TableHead>{t.pos.batch}</TableHead><TableHead>{t.common.quantity}</TableHead><TableHead>{t.sales.unitPrice}</TableHead><TableHead className="text-end">{t.common.total}</TableHead></TableRow></TableHeader>
            <TableBody>{s.items?.map((i) => (
              <TableRow key={i.id}>
                <TableCell>{productName(i, lang)}</TableCell>
                <TableCell className="text-xs"><span className="ltr-nums">{i.batchNumber}</span> · {day(i.expiryDate, lang)}</TableCell>
                <TableCell className="ltr-nums">{i.quantity}{i.returnedQuantity > 0 && <span className="ms-1 text-xs text-muted-foreground">(−{i.returnedQuantity})</span>}</TableCell>
                <TableCell><Money value={i.unitPrice} /></TableCell>
                <TableCell className="text-end"><Money value={i.lineTotal} /></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
          <div className="ms-auto max-w-xs space-y-1 text-sm">
            <div className="flex justify-between"><span>{t.pos.subtotal}</span><Money value={s.subtotal} /></div>
            {Number(s.discount) > 0 && <div className="flex justify-between"><span>{t.pos.discount}</span><span>−<Money value={s.discount} /></span></div>}
            <div className="flex justify-between border-t pt-1 font-semibold"><span>{t.pos.total}</span><Money value={s.total} /></div>
            {s.payments.map((p, i) => <div key={i} className="flex justify-between"><span>{t.pos.methods[p.method]}</span><Money value={p.amount} /></div>)}
            <div className="flex justify-between"><span>{t.pos.amountPaid}</span><Money value={s.amountPaid} /></div>
            <div className="flex justify-between"><span>{t.pos.change}</span><Money value={s.changeDue} /></div>
            {Number(s.refundedAmount) > 0 && <>
              <div className="flex justify-between text-destructive"><span>{t.sales.refunded}</span><span>−<Money value={s.refundedAmount} /></span></div>
              <div className="flex justify-between font-semibold"><span>{t.sales.netTotal}</span><Money value={s.netTotal} /></div>
            </>}
          </div>
          {s.pharmacy?.invoiceFooter && <p className="border-t pt-3 text-center text-sm text-muted-foreground">{s.pharmacy.invoiceFooter}</p>}
        </CardContent>
      </Card>
      {!!s.returns?.length && (
        <Card className="no-print mx-auto mt-4 max-w-3xl">
          <CardHeader><CardTitle className="text-base">{t.sales.returns}</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">{s.returns.map((r) => (
            <div key={r.id} className="flex justify-between"><Link className="text-primary hover:underline" href={`/returns/${r.id}`}>#{r.number} · {dateTime(r.createdAt, lang)}</Link><Money value={r.refundAmount} /></div>
          ))}</CardContent>
        </Card>
      )}
    </RequirePermission>
  );
}
