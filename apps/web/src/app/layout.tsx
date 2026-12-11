import type { Metadata } from 'next';
import { IBM_Plex_Sans_Arabic } from 'next/font/google';
import { cookies } from 'next/headers';
import { LANG_COOKIE, type Lang } from '@/lib/i18n';
import './globals.css';
import { Providers } from './providers';

const plex = IBM_Plex_Sans_Arabic({ subsets: ['arabic', 'latin'], weight: ['400', '500', '600', '700'], variable: '--font-plex', display: 'swap' });

export const metadata: Metadata = { title: 'PharmaFlow — فارما فلو', description: 'Pharmacy management' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang: Lang = (await cookies()).get(LANG_COOKIE)?.value === 'en' ? 'en' : 'ar';
  return (
    <html lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} className={plex.variable}>
      <body className="font-sans">
        <Providers lang={lang}>{children}</Providers>
      </body>
    </html>
  );
}
