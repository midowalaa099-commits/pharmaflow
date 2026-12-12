import type { Metadata } from 'next';
import { IBM_Plex_Sans_Arabic } from 'next/font/google';
import { cookies } from 'next/headers';
import { LANG_COOKIE, type Lang } from '@/lib/i18n';
import './globals.css';
import { Providers } from './providers';

const plex = IBM_Plex_Sans_Arabic({ subsets: ['arabic', 'latin'], weight: ['400', '500', '600', '700'], variable: '--font-plex', display: 'swap' });

const description = 'Pharmacy management in Arabic and English: batch stock that sells the earliest expiry first, point of sale, purchases, returns and reports.';
const site = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000';

// Open Graph tags give link previews (LinkedIn, WhatsApp, Slack); src/app/opengraph-image.png is the preview image.
export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: 'PharmaFlow — فارما فلو',
  description,
  openGraph: { type: 'website', siteName: 'PharmaFlow', title: 'PharmaFlow — Pharmacy Management', description, url: '/login' },
  twitter: { card: 'summary_large_image', title: 'PharmaFlow — Pharmacy Management', description },
};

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
