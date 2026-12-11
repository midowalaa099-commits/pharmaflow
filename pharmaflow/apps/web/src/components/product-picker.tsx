'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { productName } from '@/components/app';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Paged, Product } from '@/lib/types';

/** Search-as-you-type product combobox. Enter picks the first match (barcode scanners send Enter). */
export function ProductPicker({ onPick, placeholder, autoFocus, inputRef, showStock }: { onPick: (p: Product) => void; placeholder?: string; autoFocus?: boolean; inputRef?: React.RefObject<HTMLInputElement | null>; showStock?: boolean }) {
  const { lang, t } = useI18n();
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const local = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? local;
  useEffect(() => { const id = setTimeout(() => setDebounced(text.trim()), 150); return () => clearTimeout(id); }, [text]);
  const q = useQuery({ queryKey: ['products', 'pick', debounced], queryFn: () => api<Paged<Product>>('/products', { query: { search: debounced, pageSize: 8 } }), enabled: debounced.length > 0 });
  const items = debounced ? q.data?.items ?? [] : [];
  const pick = (p: Product) => { onPick(p); setText(''); setDebounced(''); setOpen(false); setHi(0); };

  const onKey = async (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, items.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    if (e.key === 'Escape') setOpen(false);
    if (e.key === 'Enter') {
      e.preventDefault();
      const s = text.trim();
      if (!s) return;
      // Exact barcode match wins (scanner input arrives faster than the debounce).
      const exact = await api<Paged<Product>>('/products', { query: { barcode: s, pageSize: 1 } }).catch(() => null);
      if (exact?.items[0]) return pick(exact.items[0]);
      if (items[hi]) return pick(items[hi]);
    }
  };

  return (
    <div className="relative">
      <Input ref={ref} value={text} autoFocus={autoFocus} placeholder={placeholder} role="combobox" aria-expanded={open && items.length > 0} aria-autocomplete="list"
        onChange={(e) => { setText(e.target.value); setOpen(true); setHi(0); }} onKeyDown={onKey} onBlur={() => setTimeout(() => setOpen(false), 150)} onFocus={() => setOpen(true)} />
      {open && items.length > 0 && (
        <ul role="listbox" className="absolute z-40 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-popover p-1 shadow-md">
          {items.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === hi} onMouseDown={(e) => { e.preventDefault(); pick(p); }} onMouseEnter={() => setHi(i)}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-sm ${i === hi ? 'bg-accent' : ''}`}>
              <span className="truncate">{productName(p, lang)} <span className="text-xs text-muted-foreground ltr-nums">{p.sku}</span></span>
              {showStock && <span className={`shrink-0 text-xs ltr-nums ${p.stock ? 'text-muted-foreground' : 'text-destructive'}`}>{p.stock ? `${p.stock} ${t.pos.available}` : t.pos.outOfStock}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
