'use client';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useCallback, useState } from 'react';
import { EmptyState, ErrorState, NativeSelect, PageHeader, Pagination, RequirePermission, SearchInput, TableSkeleton } from '@/components/app';
import { BatchTable } from '@/components/batch-table';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { api, downloadCsv } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Batch, Paged } from '@/lib/types';

export default function BatchesPage() {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('sellable');
  const [page, setPage] = useState(1);
  const onSearch = useCallback((v: string) => { setSearch(v); setPage(1); }, []);
  const query = { search, status, page, pageSize: 25 };
  const q = useQuery({ queryKey: ['inventory', 'batches', query], queryFn: () => api<Paged<Batch>>('/inventory/batches', { query }), placeholderData: (p) => p });
  return (
    <RequirePermission perm="inventory.view">
      <PageHeader title={t.nav.batches} actions={<Button variant="outline" size="sm" onClick={() => downloadCsv('/inventory/batches', { search, status }, 'batches.csv')}><Download className="size-4" />{t.common.exportCsv}</Button>} />
      <Card className="gap-0 py-0">
        <div className="flex flex-col gap-2 border-b p-3 sm:flex-row">
          <SearchInput value={search} onChange={onSearch} placeholder={`${t.inventory.batchNumber} / ${t.common.name}`} className="sm:max-w-xs sm:flex-1" />
          <NativeSelect className="sm:w-48" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label={t.common.status}>
            <option value="sellable">{t.inventory.statusSellable}</option><option value="expiring">{t.inventory.statusExpiring}</option>
            <option value="expired">{t.inventory.statusExpired}</option><option value="inactive">{t.inventory.statusInactive}</option>
            <option value="empty">{t.inventory.statusEmpty}</option><option value="all">{t.common.all}</option>
          </NativeSelect>
        </div>
        {q.error ? <ErrorState error={q.error} /> : !q.data ? <TableSkeleton cols={8} /> : !q.data.items.length ? <EmptyState /> : <>
          <BatchTable items={q.data.items} />
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>}
      </Card>
    </RequirePermission>
  );
}
