'use client';
import Link from 'next/link';
import { BatchStatus, Money, productName } from '@/components/app';
import { BatchActions } from '@/components/batch-actions';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { day, num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Batch } from '@/lib/types';
import { cn } from '@/lib/utils';

export function BatchTable({ items }: { items: Batch[] }) {
  const { t, lang } = useI18n();
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader><TableRow>
          <TableHead>{t.nav.products}</TableHead><TableHead>{t.inventory.batchNumber}</TableHead><TableHead>{t.inventory.expiryDate}</TableHead>
          <TableHead className="text-end">{t.inventory.daysLeft}</TableHead><TableHead className="text-end">{t.common.quantity}</TableHead>
          <TableHead className="text-end hidden md:table-cell">{t.inventory.value}</TableHead><TableHead className="hidden lg:table-cell">{t.inventory.supplier}</TableHead>
          <TableHead className="hidden lg:table-cell">{t.inventory.purchaseRef}</TableHead><TableHead>{t.common.status}</TableHead><TableHead className="w-10" />
        </TableRow></TableHeader>
        <TableBody>
          {items.map((b) => (
            <TableRow key={b.id} className={cn(b.isExpired && b.quantity > 0 && 'bg-destructive/10')}>
              <TableCell>{b.product ? <Link href={`/products/${b.product.id}`} className="hover:text-primary hover:underline">{productName(b.product, lang)}</Link> : '—'}</TableCell>
              <TableCell className="ltr-nums">{b.batchNumber}</TableCell>
              <TableCell>{day(b.expiryDate, lang)}</TableCell>
              <TableCell className={cn('text-end ltr-nums', (b.daysToExpiry ?? 0) <= 30 && 'font-semibold text-destructive')}>{num(b.daysToExpiry ?? 0, lang)}</TableCell>
              <TableCell className="text-end ltr-nums">{num(b.quantity, lang)}</TableCell>
              <TableCell className="text-end hidden md:table-cell"><Money value={b.value} /></TableCell>
              <TableCell className="hidden lg:table-cell">{b.supplier?.name ?? '—'}</TableCell>
              <TableCell className="hidden lg:table-cell">{b.purchaseItem ? <Link className="text-primary hover:underline ltr-nums" href={`/purchases/${b.purchaseItem.purchase.id}`}>#{b.purchaseItem.purchase.number}</Link> : '—'}</TableCell>
              <TableCell><BatchStatus daysToExpiry={b.daysToExpiry ?? 0} isActive={b.isActive} quantity={b.quantity} /></TableCell>
              <TableCell><BatchActions batch={b} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
