import type { Lang } from './i18n';

const locale = (lang: Lang) => (lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');

export function money(v: string | number | null | undefined, currency: string, lang: Lang) {
  if (v === null || v === undefined || v === '') return '—';
  // Values arrive as decimal strings; Number() here is only for display formatting.
  return new Intl.NumberFormat(locale(lang), { style: 'currency', currency, minimumFractionDigits: 2 }).format(Number(v));
}

export const num = (v: number | string, lang: Lang) => new Intl.NumberFormat(locale(lang)).format(Number(v));

export const date = (v: string | Date | null | undefined, lang: Lang) =>
  v ? new Intl.DateTimeFormat(locale(lang), { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(v)) : '—';

export const dateTime = (v: string | Date | null | undefined, lang: Lang) =>
  v ? new Intl.DateTimeFormat(locale(lang), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(v)) : '—';

/** Date-only values (expiry dates) are stored as UTC midnight: format them in UTC to avoid off-by-one. */
export const day = (v: string | null | undefined, lang: Lang) =>
  v ? new Intl.DateTimeFormat(locale(lang), { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(v)) : '—';

export const today = () => new Date().toLocaleDateString('en-CA');
export const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toLocaleDateString('en-CA');
