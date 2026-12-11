'use client';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Can, EmptyState, ErrorState, Money, PageHeader, Pagination, RequirePermission, TableSkeleton } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Paged, SaleReturn } from '@/lib/types';

export default function ReturnsPage() {
  const { t, lang } = useI18n();
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['returns', page], queryFn: () => api<Paged<SaleReturn>>('/returns', { query: { page } }), placeholderData: (p) => p });
  return (
    <RequirePermission perm="returns.view">
      <PageHeader title={t.returns.title} actions={<Can perm="returns.create"><Button asChild size="sm"><Link href="/returns/new"><Plus className="size-4" />{t.returns.new}</Link></Button></Can>} />
      <Card className="gap-0 py-0">
        {q.error ? <ErrorState error={q.error} /> : !q.data ? <TableSkeleton /> : !q.data.items.length ? <EmptyState /> : <>
          <div className="overflow-x-auto"><Table>
            <TableHeader><TableRow><TableHead>{t.returns.number}</TableHead><TableHead>{t.common.date}</TableHead><TableHead>{t.returns.sale}</TableHead><TableHead>{t.common.reason}</TableHead><TableHead>{t.returns.refundMethod}</TableHead><TableHead className="text-end">{t.returns.refund}</TableHead></TableRow></TableHeader>
            <TableBody>{q.data.items.map((r) => (
              <TableRow key={r.id}>
                <TableCell><Link className="text-primary hover:underline ltr-nums" href={`/returns/${r.id}`}>#{r.number}</Link></TableCell>
                <TableCell>{dateTime(r.createdAt, lang)}</TableCell>
                <TableCell>{r.sale && <Link className="hover:underline ltr-nums" href={`/sales/${r.sale.id}`}>#{r.sale.number}</Link>}</TableCell>
                <TableCell className="max-w-64 truncate">{r.reason}</TableCell>
                <TableCell>{t.pos.methods[r.refundMethod]}</TableCell>
                <TableCell className="text-end"><Money value={r.refundAmount} /></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table></div>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>}
      </Card>
    </RequirePermission>
  );
}
