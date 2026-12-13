'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Download } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, ErrorState, NativeSelect, PageHeader, Pagination, RequirePermission, TableSkeleton } from '@/components/app';
import { BatchTable } from '@/components/batch-table';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { api, downloadCsv } from '@/lib/api';
import { num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Batch, Paged } from '@/lib/types';
import { cn } from '@/lib/utils';

interface Summary { expired: Bucket; within30: Bucket; within60: Bucket; within90: Bucket }
interface Bucket { batches: number; units: number }
type Tab = 'expired' | '30' | '60' | '90';

export default function ExpiryPage() {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<Tab>('expired');
  const [sort, setSort] = useState('expiryDate');
  const [page, setPage] = useState(1);
  const s = useQuery({ queryKey: ['inventory', 'expiry-summary'], queryFn: () => api<Summary>('/inventory/expiry-summary') });
  const query = tab === 'expired' ? { status: 'expired', sort, page, pageSize: 25 } : { status: 'expiring', days: Number(tab), sort, page, pageSize: 25 };
  const q = useQuery({ queryKey: ['inventory', 'batches', query], queryFn: () => api<Paged<Batch>>('/inventory/batches', { query }), placeholderData: (p) => p });
  const tabs: { key: Tab; label: string; b?: Bucket; tone: string }[] = [
    { key: 'expired', label: t.expiry.expired, b: s.data?.expired, tone: 'border-destructive/35 bg-destructive/10 text-destructive' },
    { key: '30', label: t.expiry.within30, b: s.data?.within30, tone: 'border-warning/35 bg-warning/10 text-warning' },
    { key: '60', label: t.expiry.within60, b: s.data?.within60, tone: 'border-warning/35 bg-warning/10 text-warning' },
    { key: '90', label: t.expiry.within90, b: s.data?.within90, tone: 'border-warning/35 bg-warning/10 text-warning' },
  ];
  return (
    <RequirePermission perm="inventory.view">
      <PageHeader title={t.expiry.title} actions={<Button variant="outline" size="sm" onClick={() => downloadCsv('/inventory/batches', query, `expiry-${tab}.csv`)}><Download className="size-4" />{t.common.exportCsv}</Button>} />
      <div className="mb-4 flex items-start gap-2 rounded-md border border-warning/35 bg-warning/10 p-3 text-sm text-warning"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{t.expiry.warning}</div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" role="tablist">
        {tabs.map((x) => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} onClick={() => { setTab(x.key); setPage(1); }}
            className={cn('rounded-lg border p-4 text-start transition', tab === x.key ? x.tone + ' ring-2 ring-offset-1 ring-current/30' : 'bg-card hover:bg-muted')}>
            <p className="text-sm">{x.label}</p>
            <p className="mt-1 text-2xl font-semibold ltr-nums">{x.b ? num(x.b.batches, lang) : '…'}</p>
            <p className="text-xs opacity-80">{x.b ? `${num(x.b.units, lang)} ${t.common.units}` : ''}</p>
          </button>
        ))}
      </div>
      <Card className="gap-0 py-0">
        <div className="flex items-center gap-2 border-b p-3 text-sm">
          <span className="text-muted-foreground">{t.expiry.sortBy}</span>
          <NativeSelect className="w-44" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="expiryDate">{t.inventory.expiryDate}</option><option value="quantity">{t.common.quantity}</option><option value="receivedAt">{t.inventory.received}</option>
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
