'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { EmptyState, ErrorState, Money, PageHeader, Pagination, RequirePermission, SearchInput, TableSkeleton } from '@/components/app';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Paged, Sale } from '@/lib/types';

export default function SalesPage() {
  const { t, lang } = useI18n();
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const onSearch = useCallback((v: string) => { setSearch(v); setPage(1); }, []);
  const q = useQuery({ queryKey: ['sales', search, from, to, page], queryFn: () => api<Paged<Sale>>('/sales', { query: { search, from: from || undefined, to: to || undefined, page } }), placeholderData: (p) => p });
  return (
    <RequirePermission perm="sales.view">
      <PageHeader title={t.sales.title} />
      <Card className="gap-0 py-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <SearchInput value={search} onChange={onSearch} placeholder={`${t.sales.number} / ${t.sales.customer}`} className="sm:max-w-xs" />
          <Input aria-label={t.common.from} type="date" dir="ltr" className="w-40" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
          <Input aria-label={t.common.to} type="date" dir="ltr" className="w-40" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        </div>
        {q.error ? <ErrorState error={q.error} /> : !q.data ? <TableSkeleton /> : !q.data.items.length ? <EmptyState /> : <>
          <div className="overflow-x-auto"><Table>
            <TableHeader><TableRow><TableHead>{t.sales.number}</TableHead><TableHead>{t.common.date}</TableHead><TableHead>{t.sales.cashier}</TableHead><TableHead>{t.pos.paymentMethod}</TableHead><TableHead>{t.sales.itemsCount}</TableHead><TableHead className="text-end">{t.common.total}</TableHead></TableRow></TableHeader>
            <TableBody>{q.data.items.map((s) => (
              <TableRow key={s.id}>
                <TableCell><Link className="text-primary hover:underline ltr-nums" href={`/sales/${s.id}`}>#{s.number}</Link>{!!s._count?.returns && <Badge variant="outline" className="ms-2">{t.nav.returns}</Badge>}</TableCell>
                <TableCell>{dateTime(s.createdAt, lang)}</TableCell>
                <TableCell>{s.cashier.name}</TableCell>
                <TableCell>{s.payments.map((p) => t.pos.methods[p.method]).join('، ')}</TableCell>
                <TableCell className="ltr-nums">{s._count?.items}</TableCell>
                <TableCell className="text-end"><Money value={s.total} /></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table></div>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>}
      </Card>
    </RequirePermission>
  );
}
