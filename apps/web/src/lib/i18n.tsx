'use client';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { ar, en, type Dictionary } from './dictionaries';

export type Lang = 'ar' | 'en';
export const LANG_COOKIE = 'pf_lang';

interface I18n { lang: Lang; dir: 'rtl' | 'ltr'; t: Dictionary; setLang: (l: Lang) => void }
const Ctx = createContext<I18n | null>(null);

/** Replaces {name} placeholders. */
export const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

export function I18nProvider({ initial, children }: { initial: Lang; children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  const setLang = useCallback((l: Lang) => {
    document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = l;
    document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
    setLangState(l);
  }, []);
  const value = useMemo<I18n>(() => ({ lang, dir: lang === 'ar' ? 'rtl' : 'ltr', t: lang === 'ar' ? (ar as unknown as Dictionary) : en, setLang }), [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}
