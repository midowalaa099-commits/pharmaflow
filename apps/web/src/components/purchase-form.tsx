'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Field, Money, NativeSelect, Spinner, errMsg, productName } from '@/components/app';
import { ProductPicker } from '@/components/product-picker';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { isMoney, purchasePreview } from '@/lib/calc';
import { today } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Paged, Purchase, Supplier } from '@/lib/types';

interface Row { key: string; productId: string; label: string; batchNumber: string; expiryDate: string; quantity: string; unitCost: string; sellingPrice: string }
let seq = 0;
const key = () => `r${++seq}`;

export function PurchaseForm({ purchase }: { purchase?: Purchase }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const suppliers = useQuery({ queryKey: ['suppliers', 'all'], queryFn: () => api<Paged<Supplier>>('/suppliers', { query: { pageSize: 200 } }) });
  const [supplierId, setSupplierId] = useState(purchase?.supplierId ?? '');
  const [invoiceRef, setInvoiceRef] = useState(purchase?.invoiceRef ?? '');
  const [purchaseDate, setPurchaseDate] = useState(purchase?.purchaseDate.slice(0, 10) ?? today());
  const [discount, setDiscount] = useState(purchase ? String(Number(purchase.discount)) : '0');
  const [paid, setPaid] = useState(purchase ? String(Number(purchase.paidAmount)) : '0');
  const [notes, setNotes] = useState(purchase?.notes ?? '');
  const [rows, setRows] = useState<Row[]>(() => (purchase?.items ?? []).map((i) => ({
    key: key(), productId: i.productId, label: i.product ? productName(i.product, lang) : i.productId, batchNumber: i.batchNumber, expiryDate: i.expiryDate.slice(0, 10),
    quantity: String(i.quantity), unitCost: String(Number(i.unitCost)), sellingPrice: i.sellingPrice ? String(Number(i.sellingPrice)) : '',
  })));
  const [tried, setTried] = useState(false);
  const set = (k: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === k ? { ...r, ...patch } : r)));
  const pv = purchasePreview(rows, discount, paid);

  const rowError = (r: Row) =>
    !r.batchNumber.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(r.expiryDate) || r.expiryDate <= today() || !/^[1-9]\d*$/.test(r.quantity) || !isMoney(r.unitCost) || (r.sellingPrice !== '' && !isMoney(r.sellingPrice));
  const valid = supplierId && rows.length > 0 && !rows.some(rowError) && isMoney(discount) && isMoney(paid) && !pv.discountTooHigh && !pv.paidTooHigh;

  const save = useMutation({
    mutationFn: () => {
      const body = {
        supplierId, invoiceRef: invoiceRef || undefined, purchaseDate, discount: Number(discount), paidAmount: Number(paid), notes: notes || undefined,
        items: rows.map((r) => ({ productId: r.productId, batchNumber: r.batchNumber.trim(), expiryDate: r.expiryDate, quantity: Number(r.quantity), unitCost: Number(r.unitCost), sellingPrice: r.sellingPrice ? Number(r.sellingPrice) : undefined })),
      };
      return purchase ? api<Purchase>(`/purchases/${purchase.id}`, { method: 'PUT', body }) : api<Purchase>('/purchases', { body });
    },
    onSuccess: (p) => { toast.success(t.common.saved); qc.invalidateQueries({ queryKey: ['purchases'] }); router.push(`/purchases/${p.id}`); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (valid) save.mutate(); }}>
      <Card><CardContent className="grid gap-3 sm:grid-cols-3">
        <Field label={t.nav.suppliers} htmlFor="sup" error={tried && !supplierId ? t.common.required : undefined}>
          <NativeSelect id="sup" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">{t.purchases.selectSupplier}</option>
            {suppliers.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </NativeSelect>
        </Field>
        <Field label={t.purchases.supplierInvoice} htmlFor="inv"><Input id="inv" dir="ltr" value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} /></Field>
        <Field label={t.purchases.purchaseDate} htmlFor="pd"><Input id="pd" type="date" dir="ltr" value={purchaseDate} max={today()} onChange={(e) => setPurchaseDate(e.target.value)} /></Field>
      </CardContent></Card>

      <Card className="gap-0">
        <CardHeader className="pb-3"><CardTitle className="text-base">{t.purchases.items}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="max-w-md"><ProductPicker placeholder={`${t.purchases.addItem} — ${t.common.search}`} onPick={(p) => setRows((rs) => [...rs, { key: key(), productId: p.id, label: productName(p, lang), batchNumber: '', expiryDate: '', quantity: '1', unitCost: String(Number(p.purchasePrice)), sellingPrice: '' }])} /></div>
          {tried && !rows.length && <p className="text-sm text-destructive">{t.purchases.selectProduct}</p>}
          {rows.length > 0 && <div className="overflow-x-auto"><Table>
            <TableHeader><TableRow>
              <TableHead>{t.nav.products}</TableHead><TableHead>{t.inventory.batchNumber}</TableHead><TableHead>{t.inventory.expiryDate}</TableHead>
              <TableHead className="w-24">{t.common.quantity}</TableHead><TableHead className="w-28">{t.inventory.unitCost}</TableHead><TableHead className="w-28">{t.purchases.batchSellPrice}</TableHead>
              <TableHead className="text-end">{t.purchases.lineTotal}</TableHead><TableHead className="w-10" />
            </TableRow></TableHeader>
            <TableBody>{rows.map((r, i) => {
              const bad = tried && rowError(r);
              return (
                <TableRow key={r.key} className={bad ? 'bg-destructive/5' : ''}>
                  <TableCell className="min-w-40 font-medium">{r.label}</TableCell>
                  <TableCell><Input aria-label={t.inventory.batchNumber} dir="ltr" className="min-w-28" value={r.batchNumber} onChange={(e) => set(r.key, { batchNumber: e.target.value })} aria-invalid={tried && !r.batchNumber.trim()} /></TableCell>
                  <TableCell><Input aria-label={t.inventory.expiryDate} type="date" dir="ltr" min={today()} value={r.expiryDate} onChange={(e) => set(r.key, { expiryDate: e.target.value })} aria-invalid={tried && (!r.expiryDate || r.expiryDate <= today())} /></TableCell>
                  <TableCell><Input aria-label={t.common.quantity} dir="ltr" inputMode="numeric" value={r.quantity} onChange={(e) => set(r.key, { quantity: e.target.value })} /></TableCell>
                  <TableCell><Input aria-label={t.inventory.unitCost} dir="ltr" inputMode="decimal" value={r.unitCost} onChange={(e) => set(r.key, { unitCost: e.target.value })} /></TableCell>
                  <TableCell><Input aria-label={t.purchases.batchSellPrice} dir="ltr" inputMode="decimal" placeholder={t.common.optional} value={r.sellingPrice} onChange={(e) => set(r.key, { sellingPrice: e.target.value })} /></TableCell>
                  <TableCell className="text-end"><Money value={pv.lineTotals[i]} /></TableCell>
                  <TableCell><Button type="button" size="icon" variant="ghost" aria-label={t.common.remove} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 className="size-4" /></Button></TableCell>
                </TableRow>
              );
            })}</TableBody>
          </Table></div>}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardContent className="space-y-3">
          <Field label={t.common.notes} htmlFor="notes"><Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          <p className="text-sm text-muted-foreground">{t.purchases.draftNote}</p>
        </CardContent></Card>
        <Card><CardContent className="space-y-3">
          <div className="flex justify-between text-sm"><span>{t.purchases.subtotal}</span><Money value={pv.subtotal} /></div>
          <Field label={t.purchases.discount} htmlFor="disc" error={pv.discountTooHigh || (tried && !isMoney(discount)) ? t.common.error : undefined}><Input id="disc" dir="ltr" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
          <div className="flex justify-between font-semibold"><span>{t.common.total}</span><Money value={pv.total} /></div>
          <Field label={t.purchases.paidAmount} htmlFor="paid" error={pv.paidTooHigh || (tried && !isMoney(paid)) ? t.common.error : undefined}><Input id="paid" dir="ltr" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} /></Field>
          <Button type="submit" className="w-full" disabled={save.isPending}>{save.isPending && <Spinner />}{t.purchases.saveDraft}</Button>
        </CardContent></Card>
      </div>
    </form>
  );
}
