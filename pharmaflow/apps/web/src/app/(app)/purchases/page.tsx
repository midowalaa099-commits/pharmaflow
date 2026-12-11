'use client';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Can, EmptyState, ErrorState, Money, NativeSelect, PageHeader, Pagination, RequirePermission, TableSkeleton } from '@/components/app';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Paged, Purchase } from '@/lib/types';

const tone = { DRAFT: 'secondary', CONFIRMED: 'default', CANCELLED: 'outline' } as const;

export default function PurchasesPage() {
  const { t, lang } = useI18n();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['purchases', status, page], queryFn: () => api<Paged<Purchase>>('/purchases', { query: { status: status || undefined, page } }), placeholderData: (p) => p });
  return (
    <RequirePermission perm="purchases.view">
      <PageHeader title={t.purchases.title} actions={<Can perm="purchases.manage"><Button asChild size="sm"><Link href="/purchases/new"><Plus className="size-4" />{t.purchases.new}</Link></Button></Can>} />
      <Card className="gap-0 py-0">
        <div className="flex gap-2 border-b p-3">
          <NativeSelect aria-label={t.common.status} className="w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">{t.common.all}</option>
            {Object.entries(t.purchases.statuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </NativeSelect>
        </div>
        {q.error ? <ErrorState error={q.error} /> : !q.data ? <TableSkeleton /> : !q.data.items.length ? <EmptyState /> : <>
          <div className="overflow-x-auto"><Table>
            <TableHeader><TableRow><TableHead>{t.purchases.number}</TableHead><TableHead>{t.nav.suppliers}</TableHead><TableHead>{t.purchases.purchaseDate}</TableHead><TableHead>{t.purchases.items}</TableHead><TableHead>{t.common.status}</TableHead><TableHead className="text-end">{t.common.total}</TableHead></TableRow></TableHeader>
            <TableBody>{q.data.items.map((p) => (
              <TableRow key={p.id}>
                <TableCell><Link className="text-primary hover:underline ltr-nums" href={`/purchases/${p.id}`}>#{p.number}</Link></TableCell>
                <TableCell>{p.supplier.name}</TableCell>
                <TableCell>{date(p.purchaseDate, lang)}</TableCell>
                <TableCell className="ltr-nums">{p._count?.items ?? '—'}</TableCell>
                <TableCell><Badge variant={tone[p.status]}>{t.purchases.statuses[p.status]}</Badge></TableCell>
                <TableCell className="text-end"><Money value={p.total} /></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table></div>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>}
      </Card>
    </RequirePermission>
  );
}
