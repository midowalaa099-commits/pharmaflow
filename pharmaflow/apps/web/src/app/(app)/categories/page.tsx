'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, EmptyState, ErrorState, Field, PageHeader, RequirePermission, TableSkeleton, errMsg } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Category } from '@/lib/types';

export default function CategoriesPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Partial<Category> | null>(null);
  const q = useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/categories') });
  const done = () => { qc.invalidateQueries({ queryKey: ['categories'] }); toast.success(t.common.saved); };
  const save = useMutation({
    mutationFn: (c: Partial<Category>) => c.id ? api(`/categories/${c.id}`, { method: 'PATCH', body: { nameAr: c.nameAr, nameEn: c.nameEn || undefined } }) : api('/categories', { body: { nameAr: c.nameAr, nameEn: c.nameEn || undefined } }),
    onSuccess: () => { setEditing(null); done(); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const del = useMutation({ mutationFn: (id: string) => api(`/categories/${id}`, { method: 'DELETE' }), onSuccess: done, onError: (e) => toast.error(errMsg(e, t.common.error)) });
  return (
    <RequirePermission perm="categories.manage">
      <PageHeader title={t.categories.title} actions={<Button size="sm" onClick={() => setEditing({ nameAr: '', nameEn: '' })}><Plus className="size-4" />{t.categories.new}</Button>} />
      <Card className="gap-0 py-0">
        {q.error ? <ErrorState error={q.error} /> : !q.data ? <TableSkeleton cols={3} /> : !q.data.length ? <EmptyState /> : (
          <Table>
            <TableHeader><TableRow><TableHead>{t.products.nameAr}</TableHead><TableHead>{t.products.nameEn}</TableHead><TableHead className="text-end">{t.categories.productCount}</TableHead><TableHead className="w-28" /></TableRow></TableHeader>
            <TableBody>
              {q.data.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.nameAr}</TableCell><TableCell>{c.nameEn ?? '—'}</TableCell>
                  <TableCell className="text-end ltr-nums">{c._count?.products ?? 0}</TableCell>
                  <TableCell className="text-end">
                    <Button variant="ghost" size="icon" onClick={() => setEditing(c)} aria-label={t.common.edit}><Pencil className="size-4" /></Button>
                    <ConfirmButton variant="ghost" size="icon" title={t.common.delete} description={t.categories.deleteConfirm} onConfirm={() => del.mutate(c.id)} destructive><Trash2 className="size-4 text-destructive" /></ConfirmButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing?.id ? t.common.edit : t.categories.new}</DialogTitle></DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (editing?.nameAr?.trim()) save.mutate(editing); }}>
            <Field label={t.products.nameAr} htmlFor="cat-ar"><Input id="cat-ar" required value={editing?.nameAr ?? ''} onChange={(e) => setEditing({ ...editing, nameAr: e.target.value })} /></Field>
            <Field label={t.products.nameEn} htmlFor="cat-en"><Input id="cat-en" dir="ltr" value={editing?.nameEn ?? ''} onChange={(e) => setEditing({ ...editing, nameEn: e.target.value })} /></Field>
            <DialogFooter><Button type="submit" disabled={save.isPending}>{t.common.save}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </RequirePermission>
  );
}
