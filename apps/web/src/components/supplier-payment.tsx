'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { errMsg, Field, Money, NativeSelect, Spinner } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Supplier } from '@/lib/types';

export function SupplierPaymentButton({ supplier }: { supplier: Supplier }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('CASH');
  const [note, setNote] = useState('');
  const pay = useMutation({
    mutationFn: () => api(`/suppliers/${supplier.id}/payments`, { body: { amount: Number(amount), method, note: note || undefined } }),
    onSuccess: () => { toast.success(t.common.saved); setOpen(false); setAmount(''); setNote(''); qc.invalidateQueries({ queryKey: ['suppliers'] }); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const valid = /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0 && Number(amount) <= Number(supplier.balance);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline" disabled={Number(supplier.balance) <= 0}>{t.suppliers.pay}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{t.suppliers.payTitle}</DialogTitle><DialogDescription>{supplier.name} · {t.suppliers.balance}: <Money value={supplier.balance} /></DialogDescription></DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (valid) pay.mutate(); }}>
          <Field label={t.suppliers.amount} htmlFor="amt"><Input id="amt" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label={t.suppliers.method} htmlFor="method"><NativeSelect id="method" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(t.pos.methods).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect></Field>
          <Field label={t.common.notes} htmlFor="note"><Input id="note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <DialogFooter><Button type="submit" disabled={!valid || pay.isPending}>{pay.isPending && <Spinner />}{t.common.save}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
