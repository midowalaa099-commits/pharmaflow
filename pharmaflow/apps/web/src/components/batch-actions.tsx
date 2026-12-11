'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, MoreHorizontal, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { errMsg, Field, Spinner } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import type { Batch } from '@/lib/types';

type Mode = 'adjust' | 'writeoff' | 'status' | null;

/** Audited stock actions for one batch. Each requires a reason and is permission-checked by the API. */
export function BatchActions({ batch }: { batch: Batch }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const close = () => { setMode(null); setQty(''); setReason(''); };
  const run = useMutation({
    mutationFn: () => {
      if (mode === 'adjust') return api('/inventory/adjustments', { body: { batchId: batch.id, quantityChange: Number(qty), reason } });
      if (mode === 'writeoff') return api(`/inventory/batches/${batch.id}/write-off`, { body: { reason, ...(qty && { quantity: Number(qty) }) } });
      return api(`/inventory/batches/${batch.id}/status`, { method: 'PATCH', body: { isActive: !batch.isActive, reason } });
    },
    onSuccess: () => { toast.success(t.common.saved); close(); qc.invalidateQueries(); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  if (!can('inventory.adjust') && !can('inventory.writeoff')) return null;
  const valid = reason.trim().length >= 3 && (mode !== 'adjust' || (/^-?\d+$/.test(qty) && Number(qty) !== 0)) && (mode !== 'writeoff' || qty === '' || /^\d+$/.test(qty));
  const title = mode === 'adjust' ? t.inventory.adjustTitle : mode === 'writeoff' ? t.inventory.writeOffTitle : batch.isActive ? t.inventory.quarantine : t.inventory.release;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={t.common.actions}><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {can('inventory.adjust') && <DropdownMenuItem onClick={() => setMode('adjust')}><SlidersHorizontal />{t.inventory.adjust}</DropdownMenuItem>}
          {can('inventory.adjust') && <DropdownMenuItem onClick={() => setMode('status')}>{batch.isActive ? <Ban /> : <CheckCircle2 />}{batch.isActive ? t.inventory.quarantine : t.inventory.release}</DropdownMenuItem>}
          {can('inventory.writeoff') && batch.quantity > 0 && <DropdownMenuItem variant="destructive" onClick={() => setMode('writeoff')}><Trash2 />{t.inventory.writeOff}</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!mode} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{batch.product?.nameAr} · <span className="ltr-nums">{batch.batchNumber}</span> · {t.common.quantity}: <span className="ltr-nums">{batch.quantity}</span></DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (valid) run.mutate(); }}>
            {mode === 'writeoff' && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{t.inventory.writeOffHint}</p>}
            {mode === 'adjust' && <Field label={t.inventory.quantityChange} htmlFor="qty"><Input id="qty" dir="ltr" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="-1" /></Field>}
            {mode === 'writeoff' && <Field label={`${t.common.quantity} (${t.common.optional})`} htmlFor="qty"><Input id="qty" dir="ltr" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} placeholder={String(batch.quantity)} /></Field>}
            <Field label={t.common.reason} htmlFor="reason"><Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>{t.common.cancel}</Button>
              <Button type="submit" variant={mode === 'writeoff' ? 'destructive' : 'default'} disabled={!valid || run.isPending}>{run.isPending && <Spinner />}{t.common.confirm}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
