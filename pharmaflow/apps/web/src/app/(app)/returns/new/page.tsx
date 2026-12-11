'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Field, Money, NativeSelect, PageHeader, RequirePermission, Spinner, TableSkeleton, errMsg, productName } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { dateTime, day, today } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Paged, PaymentMethod, Sale, SaleReturn } from '@/lib/types';

export default function NewReturnPage() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const [number, setNumber] = useState('');
  const [saleId, setSaleId] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [restock, setRestock] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  useEffect(() => { const id = new URLSearchParams(window.location.search).get('saleId'); if (id) setSaleId(id); }, []);

  const find = useMutation({
    mutationFn: async () => {
      const r = await api<Paged<Sale>>('/sales', { query: { search: number.trim(), pageSize: 5 } });
      const s = r.items.find((x) => String(x.number) === number.trim());
      if (!s) throw new Error(t.common.noData);
      return s.id;
    },
    onSuccess: (id) => { setSaleId(id); setQty({}); setRestock({}); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const sale = useQuery({ queryKey: ['sales', saleId], queryFn: () => api<Sale>(`/sales/${saleId}`), enabled: !!saleId });
  const s = sale.data;
  const todayStr = today();
  const lines = (s?.items ?? []).map((i) => ({ item: i, remaining: i.quantity - i.returnedQuantity, expired: i.expiryDate.slice(0, 10) < todayStr }));
  const chosen = lines.filter((l) => Number(qty[l.item.id]) > 0);
  const invalid = chosen.some((l) => !/^\d+$/.test(qty[l.item.id]) || Number(qty[l.item.id]) > l.remaining);
  // Preview only: the server prorates the invoice discount and caps the refund at the sale total.
  const ratio = s && Number(s.subtotal) > 0 ? Number(s.total) / Number(s.subtotal) : 1;
  const preview = chosen.reduce((a, l) => a + Number(l.item.unitPrice) * Number(qty[l.item.id]) * ratio, 0);

  const submit = useMutation({
    mutationFn: () => api<SaleReturn>('/returns', { body: { saleId, reason, refundMethod: method, items: chosen.map((l) => ({ saleItemId: l.item.id, quantity: Number(qty[l.item.id]), restock: !l.expired && (restock[l.item.id] ?? true) })) } }),
    onSuccess: (r) => { toast.success(t.returns.created); ['returns', 'sales', 'products', 'inventory', 'dashboard'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); router.push(`/returns/${r.id}`); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const ok = chosen.length > 0 && !invalid && reason.trim().length >= 3;

  return (
    <RequirePermission perm="returns.create">
      <PageHeader title={t.returns.new} description={t.returns.refundNote} />
      <Card className="mb-4"><CardContent>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (number.trim()) find.mutate(); }}>
          <Field label={t.returns.selectSale} htmlFor="sn" className="w-48"><Input id="sn" dir="ltr" inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} /></Field>
          <Button type="submit" variant="outline" disabled={find.isPending}>{find.isPending && <Spinner />}{t.returns.findSale}</Button>
        </form>
      </CardContent></Card>
      {saleId && (sale.isLoading ? <TableSkeleton /> : s && <>
        <p className="mb-2 text-sm text-muted-foreground">{t.sales.invoice} #<span className="ltr-nums">{s.number}</span> · {dateTime(s.createdAt, lang)} · <Money value={s.total} /></p>
        <Card className="gap-0 py-0"><div className="overflow-x-auto"><Table>
          <TableHeader><TableRow><TableHead>{t.nav.products}</TableHead><TableHead>{t.pos.batch}</TableHead><TableHead>{t.returns.sold}</TableHead><TableHead>{t.returns.alreadyReturned}</TableHead><TableHead className="w-28">{t.returns.returnQty}</TableHead><TableHead>{t.returns.restock}</TableHead></TableRow></TableHeader>
          <TableBody>{lines.map(({ item, remaining, expired }) => {
            const v = qty[item.id] ?? '';
            const bad = v !== '' && (!/^\d+$/.test(v) || Number(v) > remaining);
            return (
              <TableRow key={item.id}>
                <TableCell>{productName(item, lang)}</TableCell>
                <TableCell className="text-xs"><span className="ltr-nums">{item.batchNumber}</span> · {day(item.expiryDate, lang)}</TableCell>
                <TableCell className="ltr-nums">{item.quantity}</TableCell>
                <TableCell className="ltr-nums">{item.returnedQuantity}</TableCell>
                <TableCell><Input aria-label={t.returns.returnQty} dir="ltr" inputMode="numeric" disabled={remaining === 0} placeholder={`≤ ${remaining}`} value={v} aria-invalid={bad} className={bad ? 'border-destructive' : ''} onChange={(e) => setQty({ ...qty, [item.id]: e.target.value })} /></TableCell>
                <TableCell>{expired
                  ? <span className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="size-4 shrink-0" />{t.returns.expiredWarning}</span>
                  : <input type="checkbox" aria-label={t.returns.restock} className="size-4 accent-primary" checked={restock[item.id] ?? true} onChange={(e) => setRestock({ ...restock, [item.id]: e.target.checked })} />}</TableCell>
              </TableRow>
            );
          })}</TableBody>
        </Table></div></Card>
        <Card className="mt-4"><CardContent className="grid gap-3 sm:grid-cols-[1fr_14rem]">
          <Field label={t.common.reason} htmlFor="reason" error={reason && reason.trim().length < 3 ? t.common.required : undefined}><Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="space-y-3">
            <Field label={t.returns.refundMethod} htmlFor="rm"><NativeSelect id="rm" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>{Object.entries(t.pos.methods).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect></Field>
            <div className="flex justify-between text-sm"><span>{t.returns.refund} (≈)</span><Money value={preview} /></div>
            <Button className="w-full" disabled={!ok || submit.isPending} onClick={() => submit.mutate()}>{submit.isPending && <Spinner />}{t.returns.submit}</Button>
            {!chosen.length && <p className="text-xs text-muted-foreground">{t.returns.noItems}</p>}
          </div>
        </CardContent></Card>
      </>)}
    </RequirePermission>
  );
}
