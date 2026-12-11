'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { errMsg, Field } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Supplier } from '@/lib/types';

export function SupplierDialog({ supplier, open, onClose }: { supplier?: Supplier; open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [v, setV] = useState({ name: supplier?.name ?? '', phone: supplier?.phone ?? '', address: supplier?.address ?? '', notes: supplier?.notes ?? '' });
  const save = useMutation({
    mutationFn: () => {
      const body = { name: v.name, phone: v.phone || undefined, address: v.address || undefined, notes: v.notes || undefined };
      return supplier ? api(`/suppliers/${supplier.id}`, { method: 'PATCH', body }) : api('/suppliers', { body });
    },
    onSuccess: () => { toast.success(t.common.saved); qc.invalidateQueries({ queryKey: ['suppliers'] }); onClose(); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{supplier ? t.common.edit : t.suppliers.new}</DialogTitle></DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (v.name.trim().length >= 2) save.mutate(); }}>
          <Field label={t.common.name} htmlFor="s-name"><Input id="s-name" required minLength={2} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label={t.common.phone} htmlFor="s-phone"><Input id="s-phone" dir="ltr" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
          <Field label={t.common.address} htmlFor="s-addr"><Input id="s-addr" value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} /></Field>
          <Field label={t.common.notes} htmlFor="s-notes"><Textarea id="s-notes" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
          <DialogFooter><Button type="submit" disabled={save.isPending}>{t.common.save}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
