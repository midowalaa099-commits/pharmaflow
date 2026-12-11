'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Can, ErrorState, Field, NativeSelect, PageHeader, Spinner, TableSkeleton, errMsg } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

type Pharmacy = { name: string; nameEn: string | null; phone: string | null; address: string | null; currency: string; timezone: string; maxDiscountPercent: string; invoiceFooter: string | null; whatsappPhoneNumberId: string | null };
type Audit = { id: string; action: string; entityType: string; entityId: string | null; userId: string | null; createdAt: string; metadata: unknown };

function PharmacyForm({ p }: { p: Pharmacy }) {
  const { t } = useI18n();
  const { can, reload } = useAuth();
  const qc = useQueryClient();
  const [v, setV] = useState({ name: p.name, nameEn: p.nameEn ?? '', phone: p.phone ?? '', address: p.address ?? '', currency: p.currency, timezone: p.timezone, maxDiscountPercent: String(Number(p.maxDiscountPercent)), invoiceFooter: p.invoiceFooter ?? '', whatsappPhoneNumberId: p.whatsappPhoneNumberId ?? '' });
  const editable = can('settings.manage');
  const save = useMutation({
    mutationFn: () => api('/pharmacy', { method: 'PATCH', body: { ...v, nameEn: v.nameEn || undefined, phone: v.phone || undefined, address: v.address || undefined, invoiceFooter: v.invoiceFooter || undefined, maxDiscountPercent: Number(v.maxDiscountPercent), currency: v.currency.toUpperCase() } }),
    onSuccess: () => { toast.success(t.common.saved); qc.invalidateQueries({ queryKey: ['pharmacy'] }); reload(); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const pct = Number(v.maxDiscountPercent);
  const ok = v.name.trim().length > 0 && /^[A-Za-z]{3}$/.test(v.currency) && Number.isFinite(pct) && pct >= 0 && pct <= 100;
  const f = (k: keyof typeof v, label: string, ltr = false) => <Field label={label} htmlFor={`ph-${k}`}><Input id={`ph-${k}`} dir={ltr ? 'ltr' : undefined} disabled={!editable} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>;
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (ok) save.mutate(); }}>
      {f('name', t.settings.nameAr)}{f('nameEn', t.settings.nameEn, true)}{f('phone', t.common.phone, true)}{f('address', t.common.address)}
      {f('currency', t.settings.currency, true)}{f('timezone', t.settings.timezone, true)}{f('maxDiscountPercent', t.settings.maxDiscount, true)}{f('whatsappPhoneNumberId', t.settings.whatsapp, true)}
      <Field label={t.settings.invoiceFooter} htmlFor="ph-footer" className="sm:col-span-2"><Textarea id="ph-footer" disabled={!editable} value={v.invoiceFooter} onChange={(e) => setV({ ...v, invoiceFooter: e.target.value })} /></Field>
      <p className="flex items-center gap-2 text-xs text-muted-foreground sm:col-span-2"><MessageCircle className="size-4" />{t.settings.whatsappHint}</p>
      {editable && <div><Button type="submit" disabled={!ok || save.isPending}>{save.isPending && <Spinner />}{t.common.save}</Button></div>}
    </form>
  );
}

function PasswordForm() {
  const { t } = useI18n();
  const [v, setV] = useState({ currentPassword: '', newPassword: '' });
  const save = useMutation({
    mutationFn: () => api('/auth/change-password', { body: v }),
    onSuccess: () => { toast.success(t.auth.passwordChanged); setV({ currentPassword: '', newPassword: '' }); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (v.currentPassword && v.newPassword.length >= 8) save.mutate(); }}>
      <Field label={t.auth.currentPassword} htmlFor="cp"><Input id="cp" type="password" autoComplete="current-password" dir="ltr" value={v.currentPassword} onChange={(e) => setV({ ...v, currentPassword: e.target.value })} /></Field>
      <Field label={t.auth.newPassword} htmlFor="np" hint={t.auth.minPassword}><Input id="np" type="password" autoComplete="new-password" dir="ltr" value={v.newPassword} onChange={(e) => setV({ ...v, newPassword: e.target.value })} /></Field>
      <Button type="submit" disabled={!v.currentPassword || v.newPassword.length < 8 || save.isPending}>{t.auth.changePassword}</Button>
    </form>
  );
}

function AuditLog() {
  const { t, lang } = useI18n();
  const q = useQuery({ queryKey: ['audit'], queryFn: () => api<Audit[]>('/pharmacy/audit-logs') });
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data) return <TableSkeleton />;
  return (
    <div className="max-h-96 overflow-auto"><Table>
      <TableHeader><TableRow><TableHead>{t.common.date}</TableHead><TableHead>{t.settings.action}</TableHead><TableHead>{t.settings.entity}</TableHead><TableHead>{t.common.details}</TableHead></TableRow></TableHeader>
      <TableBody>{q.data.map((a) => (
        <TableRow key={a.id}><TableCell className="whitespace-nowrap text-xs">{dateTime(a.createdAt, lang)}</TableCell><TableCell className="font-mono text-xs" dir="ltr">{a.action}</TableCell><TableCell className="text-xs">{a.entityType}</TableCell>
          <TableCell className="max-w-72 truncate font-mono text-xs text-muted-foreground" dir="ltr">{a.metadata ? JSON.stringify(a.metadata) : ''}</TableCell></TableRow>
      ))}</TableBody>
    </Table></div>
  );
}

export default function SettingsPage() {
  const { t, lang, setLang } = useI18n();
  const ph = useQuery({ queryKey: ['pharmacy'], queryFn: () => api<Pharmacy>('/pharmacy') });
  return (
    <>
      <PageHeader title={t.settings.title} />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card><CardHeader><CardTitle className="text-base">{t.settings.pharmacy}</CardTitle></CardHeader>
          <CardContent>{ph.error ? <ErrorState error={ph.error} /> : !ph.data ? <TableSkeleton rows={4} cols={2} /> : <PharmacyForm p={ph.data} />}</CardContent></Card>
        <div className="space-y-4">
          <Card><CardHeader><CardTitle className="text-base">{t.settings.language}</CardTitle></CardHeader>
            <CardContent><NativeSelect aria-label={t.settings.language} value={lang} onChange={(e) => setLang(e.target.value as 'ar' | 'en')}><option value="ar">العربية</option><option value="en">English</option></NativeSelect></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">{t.auth.changePassword}</CardTitle></CardHeader><CardContent><PasswordForm /></CardContent></Card>
        </div>
      </div>
      <Can perm="audit.view"><Card className="mt-4"><CardHeader><CardTitle className="text-base">{t.settings.audit}</CardTitle></CardHeader><CardContent className="px-0"><AuditLog /></CardContent></Card></Can>
    </>
  );
}
