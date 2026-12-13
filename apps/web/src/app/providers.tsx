'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { ApiError } from '@/lib/api';
import { AuthProvider } from '@/lib/auth';
import { useFx } from '@/lib/fx';
import { I18nProvider, type Lang } from '@/lib/i18n';

export function Providers({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  useFx();
  const [qc] = useState(() => new QueryClient({
    defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 } },
  }));
  return (
    <QueryClientProvider client={qc}>
      <I18nProvider initial={lang}>
        <AuthProvider>{children}</AuthProvider>
        <Toaster position={lang === 'ar' ? 'top-left' : 'top-right'} dir={lang === 'ar' ? 'rtl' : 'ltr'} />
      </I18nProvider>
    </QueryClientProvider>
  );
}
