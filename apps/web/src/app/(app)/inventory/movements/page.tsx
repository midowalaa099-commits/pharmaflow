'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { EmptyState, ErrorState, NativeSelect, PageHeader, Pagination, RequirePermission, SearchInput, TableSkeleton, productName } from '@/components/app';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dateTime, num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Movement, Paged } from '@/lib/types';

const refLink = (m: Movement) => m.referenceType === 'SALE' ? `/sales/${m.referenceId}` : m.referenceType === 'PURCHASE' ? `/purchases/${m.referenceId}` : m.referenceType === 'RETURN' ? `/returns/${m.referenceId}` : null;

export default function MovementsPage() {
  const { t, lang } = useI18n();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const onSearch = useCallback((v: string) => { setSearch(v); setPage(1); }, []);
  const query = { search, type, from, to, page, pageSize: 30 };
  const q = useQuery({ queryKey: ['inventory', 'movements', query], queryFn: () => api<Paged<Movement>>('/inventory/movements', { query }), placeholderData: (p) => p });
  const types = t.inventory.types as Record<string, string>;
  return (
    <RequirePermission perm="inventory.view">
      <PageHeader title={t.nav.movements} />
      <Card className="gap-0 py-0">
        <div className="flex flex-col gap-2 border-b p-3 sm:flex-row sm:flex-wrap">
          <SearchInput value={search} onChange={onSearch} placeholder={t.common.name} className="sm:max-w-xs sm:flex-1" />
          <NativeSelect className="sm:w-40" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} aria-label={t.inventory.movementType}>
            <option value="">{t.common.all}</option>{Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </NativeSelect>
          <Input type="date" className="sm:w-40" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t.common.from} />
          <Input type="date" className="sm:w-40" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t.common.to} />
        </div>
        {q.error ? <ErrorState error={q.error} /> : !q.data ? <TableSkeleton cols={7} /> : !q.data.items.length ? <EmptyState /> : <>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>{t.common.date}</TableHead><TableHead>{t.nav.products}</TableHead><TableHead>{t.inventory.batchNumber}</TableHead><TableHead>{t.common.type}</TableHead><TableHead className="text-end">{t.common.quantity}</TableHead><TableHead className="text-end">{t.inventory.balanceAfter}</TableHead><TableHead>{t.common.user}</TableHead><TableHead>{t.common.reason}</TableHead></TableRow></TableHeader>
              <TableBody>
                {q.data.items.map((m) => {
                  const href = refLink(m);
                  return (
                    <TableRow key={m.id}>
                      <TableCell className="text-muted-foreground">{dateTime(m.createdAt, lang)}</TableCell>
                      <TableCell>{productName(m.product, lang)}</TableCell>
                      <TableCell className="ltr-nums">{m.batch.batchNumber}</TableCell>
                      <TableCell>{href ? <Link href={href}><Badge variant="outline">{types[m.type]}</Badge></Link> : <Badge variant="outline">{types[m.type]}</Badge>}</TableCell>
                      <TableCell className={`text-end font-medium ltr-nums ${m.quantity < 0 ? 'text-destructive' : 'text-emerald-700'}`}>{m.quantity > 0 ? '+' : ''}{num(m.quantity, lang)}</TableCell>
                      <TableCell className="text-end ltr-nums">{num(m.balanceAfter, lang)}</TableCell>
                      <TableCell>{m.userName}</TableCell>
                      <TableCell className="max-w-48 truncate text-muted-foreground" title={m.reason ?? ''}>{m.reason ?? '—'}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>}
      </Card>
    </RequirePermission>
  );
}
