'use client';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { Can, EmptyState, ErrorState, Money, PageHeader, Pagination, RequirePermission, SearchInput, TableSkeleton } from '@/components/app';
import { SupplierDialog } from '@/components/supplier-dialog';
import { SupplierPaymentButton } from '@/components/supplier-payment';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Paged, Supplier } from '@/lib/types';

export default function SuppliersPage() {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const onSearch = useCallback((v: string) => { setSearch(v); setPage(1); }, []);
  const q = useQuery({ queryKey: ['suppliers', search, page], queryFn: () => api<Paged<Supplier>>('/suppliers', { query: { search, page } }), placeholderData: (p) => p });
  return (
    <RequirePermission perm="suppliers.view">
      <PageHeader title={t.suppliers.title} actions={<Can perm="suppliers.manage"><Button size="sm" onClick={() => setCreating(true)}><Plus className="size-4" />{t.suppliers.new}</Button></Can>} />
      <Card className="gap-0 py-0">
        <div className="border-b p-3"><SearchInput value={search} onChange={onSearch} placeholder={t.common.search} className="sm:max-w-xs" /></div>
        {q.error ? <ErrorState error={q.error} /> : !q.data ? <TableSkeleton cols={4} /> : !q.data.items.length ? <EmptyState title={t.suppliers.empty} /> : <>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>{t.common.name}</TableHead><TableHead>{t.common.phone}</TableHead><TableHead className="hidden md:table-cell">{t.common.address}</TableHead><TableHead className="text-end">{t.suppliers.balance}</TableHead><TableHead className="w-32" /></TableRow></TableHeader>
              <TableBody>
                {q.data.items.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell><Link className="font-medium hover:text-primary hover:underline" href={`/suppliers/${s.id}`}>{s.name}</Link></TableCell>
                    <TableCell className="ltr-nums">{s.phone ?? '—'}</TableCell>
                    <TableCell className="hidden md:table-cell">{s.address ?? '—'}</TableCell>
                    <TableCell className="text-end"><Money value={s.balance} className={Number(s.balance) > 0 ? 'font-semibold' : ''} /></TableCell>
                    <TableCell className="text-end"><Can perm="suppliers.manage"><SupplierPaymentButton supplier={s} /></Can></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>}
      </Card>
      {creating && <SupplierDialog open onClose={() => setCreating(false)} />}
    </RequirePermission>
  );
}
