'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus, Printer, ShoppingCart, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Field, Money, NativeSelect, PageHeader, RequirePermission, Spinner, errMsg, productName } from '@/components/app';
import { ProductPicker } from '@/components/product-picker';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { changeDue, isMoney } from '@/lib/calc';
import { day } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { PaymentMethod, Product, Sale } from '@/lib/types';

interface CartLine { product: Product; quantity: number }
interface Quote { lines: { productId: string; batchNumber: string; expiryDate: string; quantity: number; unitPrice: string; lineTotal: string }[]; subtotal: string; discount: string; total: string }

export default function PosPage() {
  const { t, lang } = useI18n();
  const { user, can } = useAuth();
  const qc = useQueryClient();
  const scanRef = useRef<HTMLInputElement>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [tendered, setTendered] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [done, setDone] = useState<Sale | null>(null);
  const maxPct = Number(user?.pharmacy.maxDiscountPercent ?? 0);
  const canDiscount = can('sales.discount');

  const add = useCallback((p: Product) => {
    if (p.stock <= 0) { toast.error(`${productName(p, lang)}: ${t.pos.outOfStock}`); return; }
    setCart((c) => {
      const ex = c.find((l) => l.product.id === p.id);
      if (ex) return c.map((l) => (l.product.id === p.id ? { ...l, quantity: Math.min(l.quantity + 1, p.stock) } : l));
      return [...c, { product: p, quantity: 1 }];
    });
  }, [lang, t]);
  const setQty = (id: string, q: number) => setCart((c) => c.map((l) => (l.product.id === id ? { ...l, quantity: Math.max(1, Math.min(q, l.product.stock)) } : l)));

  // The server quote is the source of truth for FEFO batches and prices.
  const items = cart.map((l) => ({ productId: l.product.id, quantity: l.quantity }));
  const disc = canDiscount && isMoney(discount) ? Number(discount) : 0;
  const quote = useQuery({
    queryKey: ['quote', items, disc],
    queryFn: () => api<Quote>('/sales/quote', { body: { items, discount: disc || undefined } }),
    enabled: items.length > 0, retry: false, placeholderData: (p) => p,
  });
  const total = Number(quote.data?.total ?? 0);
  const change = method === 'CASH' ? changeDue(total, tendered) : 0;
  const ready = items.length > 0 && quote.data && !quote.error && !quote.isFetching && change !== null;

  const sell = useMutation({
    mutationFn: () => api<Sale>('/sales', { body: { items, discount: disc || undefined, paymentMethod: method, amountPaid: method === 'CASH' && tendered ? Number(tendered) : undefined, customerName: customerName || undefined } }),
    onSuccess: (s) => {
      setDone(s); setCart([]); setDiscount(''); setTendered(''); setCustomerName('');
      ['products', 'inventory', 'dashboard', 'sales'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: (e) => { toast.error(errMsg(e, t.common.error)); qc.invalidateQueries({ queryKey: ['quote'] }); },
  });
  const complete = useCallback(() => { if (ready && !sell.isPending) sell.mutate(); }, [ready, sell]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') { e.preventDefault(); scanRef.current?.focus(); }
      if (e.key === 'F9') { e.preventDefault(); complete(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [complete]);

  return (
    <RequirePermission perm="sales.create">
      <PageHeader title={t.pos.title} description={t.pos.fefoNote} />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card className="gap-3">
          <CardContent className="space-y-3">
            <ProductPicker inputRef={scanRef} autoFocus showStock placeholder={t.pos.scan} onPick={add} />
            {!cart.length ? (
              <div className="flex flex-col items-center gap-2 py-16 text-muted-foreground"><ShoppingCart className="size-10" /><p>{t.pos.emptyCart}</p></div>
            ) : (
              <ul className="divide-y rounded-md border">
                {cart.map((l) => {
                  const qLines = quote.data?.lines.filter((x) => x.productId === l.product.id) ?? [];
                  const lineTotal = qLines.reduce((a, x) => a + Number(x.lineTotal), 0);
                  return (
                    <li key={l.product.id} className="flex flex-wrap items-center gap-3 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{productName(l.product, lang)}</p>
                        <p className="text-xs text-muted-foreground">
                          <span className="ltr-nums">{l.product.stock}</span> {t.pos.available}
                          {qLines.map((x) => <span key={x.batchNumber} className="ms-2">· {t.pos.batch} <span className="ltr-nums">{x.batchNumber}</span> ({day(x.expiryDate, lang)}) ×<span className="ltr-nums">{x.quantity}</span></span>)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="icon" variant="outline" className="size-8" aria-label="-" onClick={() => setQty(l.product.id, l.quantity - 1)}><Minus className="size-3" /></Button>
                        <Input aria-label={t.common.quantity} dir="ltr" className="h-8 w-14 text-center" inputMode="numeric" value={l.quantity} onChange={(e) => setQty(l.product.id, Number(e.target.value.replace(/\D/g, '')) || 1)} />
                        <Button size="icon" variant="outline" className="size-8" aria-label="+" disabled={l.quantity >= l.product.stock} onClick={() => setQty(l.product.id, l.quantity + 1)}><Plus className="size-3" /></Button>
                      </div>
                      <div className="w-24 text-end">{qLines.length ? <Money value={lineTotal} /> : '—'}</div>
                      <Button size="icon" variant="ghost" aria-label={t.common.remove} onClick={() => setCart((c) => c.filter((x) => x.product.id !== l.product.id))}><Trash2 className="size-4" /></Button>
                    </li>
                  );
                })}
              </ul>
            )}
            {quote.error && <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{errMsg(quote.error, t.common.error)}</p>}
          </CardContent>
        </Card>

        <Card className="h-fit lg:sticky lg:top-4">
          <CardHeader><CardTitle className="text-base">{t.pos.cart}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between text-sm"><span>{t.pos.subtotal}</span><Money value={quote.data?.subtotal ?? 0} /></div>
            {canDiscount
              ? <Field label={t.pos.discount} htmlFor="disc" hint={t.pos.maxDiscount.replace('{p}', String(maxPct))}><Input id="disc" dir="ltr" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" /></Field>
              : <p className="text-xs text-muted-foreground">{t.pos.noDiscountPermission}</p>}
            <div className="flex items-baseline justify-between border-t pt-3"><span className="font-semibold">{t.pos.total}</span><span className="text-2xl font-bold"><Money value={quote.data?.total ?? 0} /></span></div>
            <Field label={t.pos.paymentMethod} htmlFor="pm"><NativeSelect id="pm" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>{Object.entries(t.pos.methods).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect></Field>
            {method === 'CASH' && <>
              <Field label={t.pos.amountPaid} htmlFor="tend"><Input id="tend" dir="ltr" inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} placeholder={quote.data?.total} /></Field>
              <div className={`flex justify-between text-sm ${change === null ? 'text-destructive' : ''}`}><span>{t.pos.change}</span>{change === null ? '—' : <Money value={change} />}</div>
            </>}
            <Field label={t.pos.customerName} htmlFor="cust"><Input id="cust" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder={t.common.optional} /></Field>
            <Button className="h-11 w-full text-base" disabled={!ready || sell.isPending} onClick={complete}>{sell.isPending && <Spinner />}{t.pos.complete}</Button>
            {cart.length > 0 && <Button variant="ghost" className="w-full" onClick={() => setCart([])}>{t.pos.clear}</Button>}
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!done} onOpenChange={(o) => { if (!o) { setDone(null); setTimeout(() => scanRef.current?.focus(), 50); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t.pos.completed} · #<span className="ltr-nums">{done?.number}</span></DialogTitle></DialogHeader>
          {done && <div className="space-y-1 text-sm">
            <div className="flex justify-between"><span>{t.pos.total}</span><Money value={done.total} /></div>
            <div className="flex justify-between"><span>{t.pos.amountPaid}</span><Money value={done.amountPaid} /></div>
            <div className="flex justify-between font-semibold"><span>{t.pos.change}</span><Money value={done.changeDue} /></div>
          </div>}
          <DialogFooter>
            <Button variant="outline" asChild><Link href={`/sales/${done?.id}?print=1`}><Printer className="size-4" />{t.pos.printInvoice}</Link></Button>
            <Button onClick={() => { setDone(null); setTimeout(() => scanRef.current?.focus(), 50); }}>{t.pos.newSale}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </RequirePermission>
  );
}
