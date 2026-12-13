'use client';
// Reusable building blocks shared by every page.
import type { Permission } from '@pharmaflow/shared';
import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, Loader2, Search } from 'lucide-react';
import { forwardRef, useEffect, useState } from 'react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { money as fmtMoney } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold leading-tight sm:text-[1.75rem]">{title}</h1>
        {description && <p className="mt-1.5 max-w-prose text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, icon: Icon, tone = 'default', hint }: { label: string; value: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; tone?: 'default' | 'warning' | 'danger' | 'success'; hint?: string }) {
  // Tone colours the figure itself, so a warning reads at a glance without a coloured box.
  const tones = { default: 'text-foreground', warning: 'text-warning fx-glow-text', danger: 'text-destructive fx-glow-text', success: 'text-success fx-glow-text' };
  return (
    <Card className="h-full gap-0 py-0">
      <CardContent className="p-5">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">{Icon && <Icon className="size-4 shrink-0" />}{label}</p>
        <p className={cn('fx-materialize mt-3 break-words text-[2rem] font-semibold leading-none ltr-nums', tones[tone])}>{value}</p>
        {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

export function EmptyState({ title, hint, action }: { title?: string; hint?: string; action?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <Inbox className="size-10 text-muted-foreground/60" />
      <p className="font-medium">{title ?? t.common.noData}</p>
      {hint && <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  const forbidden = error instanceof ApiError && error.status === 403;
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <AlertTriangle className="size-9 text-destructive" />
      <p className="font-medium">{forbidden ? t.common.forbidden : error instanceof Error ? error.message : t.common.error}</p>
      {onRetry && !forbidden && <Button variant="outline" size="sm" onClick={onRetry}>{t.common.retry}</Button>}
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2 p-4" aria-busy="true">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-3">{Array.from({ length: cols }).map((_, c) => <Skeleton key={c} className="h-6 flex-1" />)}</div>
      ))}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const { t, dir } = useI18n();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const Prev = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const Next = dir === 'rtl' ? ChevronLeft : ChevronRight;
  return (
    <div className="flex items-center justify-between gap-2 border-t px-4 py-3 text-sm text-muted-foreground no-print">
      <span>{t.common.page} <span className="ltr-nums">{page}</span> {t.common.of} <span className="ltr-nums">{pages}</span> · <span className="ltr-nums">{total}</span></span>
      <div className="flex gap-1">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t.common.previous}><Prev className="size-4" /></Button>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t.common.next}><Next className="size-4" /></Button>
      </div>
    </div>
  );
}

/** Debounced search box. */
export function SearchInput({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  useEffect(() => { const id = setTimeout(() => v !== value && onChange(v), 300); return () => clearTimeout(id); }, [v, value, onChange]);
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="ps-8" type="search" />
    </div>
  );
}

export const NativeSelect = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...props }, ref) => (
  <select ref={ref} className={cn('h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50', className)} {...props} />
));
NativeSelect.displayName = 'NativeSelect';

export function Field({ label, error, children, hint, className, htmlFor }: { label: string; error?: string; hint?: string; children: React.ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function ConfirmButton({ title, description, onConfirm, children, variant = 'outline', size = 'sm', disabled, confirmLabel, destructive }: {
  title: string; description: string; onConfirm: () => unknown; children: React.ReactNode; variant?: React.ComponentProps<typeof Button>['variant']; size?: React.ComponentProps<typeof Button>['size']; disabled?: boolean; confirmLabel?: string; destructive?: boolean;
}) {
  const { t } = useI18n();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild><Button variant={variant} size={size} disabled={disabled}>{children}</Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
          <AlertDialogAction className={destructive ? 'bg-destructive text-[#2a0603] hover:bg-destructive/90' : undefined} onClick={() => onConfirm()}>{confirmLabel ?? t.common.confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function Money({ value, className }: { value: string | number | null | undefined; className?: string }) {
  const { user } = useAuth();
  const { lang } = useI18n();
  return <span className={cn('ltr-nums', className)}>{fmtMoney(value, user?.pharmacy.currency ?? 'EGP', lang)}</span>;
}

export function useMoney() {
  const { user } = useAuth();
  const { lang } = useI18n();
  return (v: string | number | null | undefined) => fmtMoney(v, user?.pharmacy.currency ?? 'EGP', lang);
}

/** Batch status badge derived from expiry and active flag. */
export function BatchStatus({ daysToExpiry, isActive, quantity }: { daysToExpiry: number; isActive: boolean; quantity: number }) {
  const { t } = useI18n();
  if (quantity === 0) return <Badge variant="secondary">{t.inventory.statusEmpty}</Badge>;
  if (daysToExpiry <= 0) return <Badge className="bg-destructive/10 text-destructive ring-1 ring-destructive/35">{t.inventory.statusExpired}</Badge>;
  if (!isActive) return <Badge className="bg-muted text-muted-foreground hover:bg-muted">{t.inventory.statusInactive}</Badge>;
  if (daysToExpiry <= 90) return <Badge className="bg-warning/10 text-warning ring-1 ring-warning/35">{t.inventory.statusExpiring}</Badge>;
  return <Badge className="bg-success/10 text-success ring-1 ring-success/35">{t.inventory.statusSellable}</Badge>;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-4 animate-spin', className)} />;
}

/** Hides content the user may not use. The API enforces the same rule; this is only UX. */
export function Can({ perm, children, fallback = null }: { perm: Permission | Permission[]; children: React.ReactNode; fallback?: React.ReactNode }) {
  const { can } = useAuth();
  return <>{can(...(Array.isArray(perm) ? perm : [perm])) ? children : fallback}</>;
}

export function RequirePermission({ perm, children }: { perm: Permission | Permission[]; children: React.ReactNode }) {
  const { t } = useI18n();
  return <Can perm={perm} fallback={<Card><CardContent><ErrorState error={new Error(t.common.forbidden)} /></CardContent></Card>}>{children}</Can>;
}

export const productName = (p: { nameAr: string; nameEn?: string | null } | { productNameAr: string; productNameEn?: string | null }, lang: string) => {
  const ar = 'nameAr' in p ? p.nameAr : p.productNameAr;
  const en = 'nameAr' in p ? p.nameEn : p.productNameEn;
  return lang === 'en' && en ? en : ar;
};

export const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
