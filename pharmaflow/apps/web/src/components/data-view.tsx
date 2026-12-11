'use client';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const cell = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const isRows = (v: unknown): v is Record<string, unknown>[] => Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === 'object' && !Array.isArray(x));

/** Renders verified tool output exactly as returned by the API (no reformatting of numbers). */
export function DataView({ data }: { data: unknown }) {
  if (isRows(data)) {
    const cols = [...new Set(data.flatMap((r) => Object.keys(r)))].filter((c) => !/id$/i.test(c) || c === 'sku');
    return (
      <div className="max-h-80 overflow-auto rounded-md border"><Table>
        <TableHeader><TableRow>{cols.map((c) => <TableHead key={c} className="whitespace-nowrap text-xs">{c}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{data.slice(0, 100).map((r, i) => <TableRow key={i}>{cols.map((c) => <TableCell key={c} className="whitespace-nowrap text-xs ltr-nums">{cell(r[c])}</TableCell>)}</TableRow>)}</TableBody>
      </Table></div>
    );
  }
  if (Array.isArray(data)) return <p className="text-sm text-muted-foreground">[]</p>;
  if (data && typeof data === 'object') {
    const entries = Object.entries(data as Record<string, unknown>);
    const scalars = entries.filter(([, v]) => !Array.isArray(v));
    const lists = entries.filter(([, v]) => Array.isArray(v));
    return (
      <div className="space-y-2">
        {scalars.length > 0 && <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md border p-2 text-xs sm:grid-cols-3">
          {scalars.map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">{k}</dt><dd className="ltr-nums font-medium">{cell(v)}</dd></div>)}
        </dl>}
        {lists.map(([k, v]) => <div key={k}><p className="mb-1 text-xs font-medium">{k}</p><DataView data={v} /></div>)}
      </div>
    );
  }
  return <p className="text-sm ltr-nums">{cell(data)}</p>;
}
