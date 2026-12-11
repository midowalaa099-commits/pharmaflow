'use client';
import { useQuery } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Can, ErrorState, Money, PageHeader, RequirePermission, StatCard, TableSkeleton, useMoney } from '@/components/app';
import { SupplierPaymentButton } from '@/components/supplier-payment';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { PaymentMethod, Purchase, Supplier } from '@/lib/types';
import { SupplierDialog } from '@/components/supplier-dialog';

type Detail = Supplier & { purchases: Purchase[]; payments: { id: string; amount: string; method: PaymentMethod; note: string | null; paidAt: string }[] };

export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const { t, lang } = useI18n();
  const m = useMoney();
  const [editing, setEditing] = useState(false);
  const q = useQuery({ queryKey: ['suppliers', id], queryFn: () => api<Detail>(`/suppliers/${id}`) });
  const s = q.data;
  return (
    <RequirePermission perm="suppliers.view">
      {q.error ? <ErrorState error={q.error} /> : !s ? <TableSkeleton /> : <>
        <PageHeader title={s.name} description={[s.phone, s.address].filter(Boolean).join(' · ')} actions={<Can perm="suppliers.manage">
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil className="size-4" />{t.common.edit}</Button>
          <SupplierPaymentButton supplier={s} />
        </Can>} />
        <div className="mb-4 grid gap-3 sm:grid-cols-3"><StatCard label={t.suppliers.balance} value={m(s.balance)} /></div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card><CardHeader><CardTitle className="text-base">{t.suppliers.recentPurchases}</CardTitle></CardHeader>
            <CardContent className="px-0"><Table>
              <TableHeader><TableRow><TableHead>{t.purchases.number}</TableHead><TableHead>{t.common.date}</TableHead><TableHead>{t.common.status}</TableHead><TableHead className="text-end">{t.common.total}</TableHead></TableRow></TableHeader>
              <TableBody>{s.purchases.map((p) => (
                <TableRow key={p.id}><TableCell><Link className="text-primary hover:underline ltr-nums" href={`/purchases/${p.id}`}>#{p.number}</Link></TableCell><TableCell>{date(p.purchaseDate, lang)}</TableCell><TableCell><Badge variant="outline">{t.purchases.statuses[p.status]}</Badge></TableCell><TableCell className="text-end"><Money value={p.total} /></TableCell></TableRow>
              ))}</TableBody>
            </Table></CardContent>
          </Card>
          <Card><CardHeader><CardTitle className="text-base">{t.suppliers.recentPayments}</CardTitle></CardHeader>
            <CardContent className="px-0"><Table>
              <TableHeader><TableRow><TableHead>{t.common.date}</TableHead><TableHead>{t.suppliers.method}</TableHead><TableHead>{t.common.notes}</TableHead><TableHead className="text-end">{t.suppliers.amount}</TableHead></TableRow></TableHeader>
              <TableBody>{s.payments.map((p) => (
                <TableRow key={p.id}><TableCell>{date(p.paidAt, lang)}</TableCell><TableCell>{t.pos.methods[p.method]}</TableCell><TableCell className="text-muted-foreground">{p.note ?? '—'}</TableCell><TableCell className="text-end"><Money value={p.amount} /></TableCell></TableRow>
              ))}</TableBody>
            </Table></CardContent>
          </Card>
        </div>
        {editing && <SupplierDialog supplier={s} open onClose={() => setEditing(false)} />}
      </>}
    </RequirePermission>
  );
}
