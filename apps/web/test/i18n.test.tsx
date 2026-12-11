import { act, render, screen } from '@testing-library/react';
import { ar, en } from '@/lib/dictionaries';
import { I18nProvider, useI18n } from '@/lib/i18n';

function keys(o: object, prefix = ''): string[] {
  return Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
}

it('English and Arabic dictionaries have the same keys', () => {
  expect(keys(en).sort()).toEqual(keys(ar).sort());
});

function Probe() {
  const { t, dir, setLang } = useI18n();
  return <><p>{t.nav.dashboard}</p><p data-testid="dir">{dir}</p><button onClick={() => setLang('en')}>en</button></>;
}

it('defaults to Arabic RTL and switches the document to English LTR', () => {
  render(<I18nProvider initial="ar"><Probe /></I18nProvider>);
  expect(screen.getByText(ar.nav.dashboard)).toBeInTheDocument();
  expect(screen.getByTestId('dir')).toHaveTextContent('rtl');
  act(() => screen.getByText('en').click());
  expect(screen.getByText(en.nav.dashboard)).toBeInTheDocument();
  expect(document.documentElement.dir).toBe('ltr');
  expect(document.documentElement.lang).toBe('en');
  expect(document.cookie).toContain('pf_lang=en');
});
