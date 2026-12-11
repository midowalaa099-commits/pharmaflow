'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Pencil, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Can, ConfirmButton, ErrorState, Money, PageHeader, RequirePermission, TableSkeleton, errMsg, productName } from '@/components/app';
import { PurchaseForm } from '@/components/purchase-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { date, day } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Purchase } from '@/lib/types';

export default function PurchasePage() {
  const { id } = useParams<{ id: string }>();
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const q = useQuery({ queryKey: ['purchases', id], queryFn: () => api<Purchase>(`/purchases/${id}`) });
  const act = useMutation({
    mutationFn: (action: 'confirm' | 'cancel') => api(`/purchases/${id}/${action}`, { method: 'POST' }),
    onSuccess: (_d, action) => {
      toast.success(action === 'confirm' ? t.purchases.confirmed : t.common.saved);
      ['purchases', 'suppliers', 'products', 'inventory', 'dashboard'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const p = q.data;
  if (q.error) return <ErrorState error={q.error} />;
  if (!p) return <TableSkeleton />;
  if (editing && p.status === 'DRAFT') return <RequirePermission perm="purchases.manage"><PageHeader title={`${t.common.edit} #${p.number}`} /><PurchaseForm purchase={p} /></RequirePermission>;
  return (
    <RequirePermission perm="purchases.view">
      <PageHeader title={`${t.nav.purchases} #${p.number}`} description={`${p.supplier.name} · ${date(p.purchaseDate, lang)}${p.invoiceRef ? ` · ${p.invoiceRef}` : ''}`}
        actions={p.status === 'DRAFT' && <>
          <Can perm="purchases.manage">
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil className="size-4" />{t.common.edit}</Button>
            <ConfirmButton title={t.purchases.cancelPurchase} description={t.purchases.draftNote} onConfirm={() => act.mutate('cancel')} destructive disabled={act.isPending}><XCircle className="size-4" />{t.purchases.cancelPurchase}</ConfirmButton>
          </Can>
          <Can perm="purchases.confirm">
            <ConfirmButton variant="default" title={t.purchases.confirmPurchase} description={t.purchases.confirmHint} onConfirm={() => act.mutate('confirm')} disabled={act.isPending}><CheckCircle2 className="size-4" />{t.purchases.confirmPurchase}</ConfirmButton>
          </Can>
        </>} />
      <div className="mb-3"><Badge variant={p.status === 'CONFIRMED' ? 'default' : 'secondary'}>{t.purchases.statuses[p.status]}</Badge>
        {p.status === 'DRAFT' && <span className="ms-2 text-sm text-muted-foreground">{t.purchases.draftNote}</span>}</div>
      <Card className="gap-0 py-0"><div className="overflow-x-auto"><Table>
        <TableHeader><TableRow><TableHead>{t.nav.products}</TableHead><TableHead>{t.inventory.batchNumber}</TableHead><TableHead>{t.inventory.expiryDate}</TableHead><TableHead>{t.common.quantity}</TableHead><TableHead>{t.inventory.unitCost}</TableHead><TableHead className="text-end">{t.purchases.lineTotal}</TableHead></TableRow></TableHeader>
        <TableBody>{p.items?.map((i) => (
          <TableRow key={i.id}>
            <TableCell>{i.product ? <Link className="hover:underline" href={`/products/${i.productId}`}>{productName(i.product, lang)}</Link> : '—'}</TableCell>
            <TableCell className="ltr-nums">{i.batchNumber}</TableCell><TableCell>{day(i.expiryDate, lang)}</TableCell>
            <TableCell className="ltr-nums">{i.quantity}</TableCell><TableCell><Money value={i.unitCost} /></TableCell><TableCell className="text-end"><Money value={i.lineTotal} /></TableCell>
          </TableRow>
        ))}</TableBody>
      </Table></div></Card>
      <Card className="mt-4 ms-auto max-w-sm"><CardContent className="space-y-2 text-sm">
        <div className="flex justify-between"><span>{t.purchases.subtotal}</span><Money value={p.subtotal} /></div>
        <div className="flex justify-between"><span>{t.purchases.discount}</span><Money value={p.discount} /></div>
        <div className="flex justify-between font-semibold"><span>{t.common.total}</span><Money value={p.total} /></div>
        <div className="flex justify-between"><span>{t.purchases.paidAmount}</span><Money value={p.paidAmount} /></div>
        {p.notes && <p className="border-t pt-2 text-muted-foreground">{p.notes}</p>}
      </CardContent></Card>
    </RequirePermission>
  );
}
