'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '@pharmaflow/shared';
import { Languages } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Field, Spinner } from '@/components/app';
import { CrossMark } from '@/components/cross-mark';
import { LedCross } from '@/components/led-cross';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DEMO_MODE } from '@/lib/demo';
import { useI18n } from '@/lib/i18n';

export default function LoginPage() {
  const { t, lang, setLang } = useI18n();
  const { login, user } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const schema = z.object({ email: z.string().email(t.auth.emailInvalid), password: z.string().min(1, t.common.required) });
  const { register, handleSubmit, formState } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  useEffect(() => { if (user) router.replace('/dashboard'); }, [user, router]);

  const signIn = async (email: string, password: string) => {
    setError(null);
    try {
      await login(email, password);
      router.replace('/dashboard');
    } catch (e) {
      setError(e instanceof ApiError && e.status === 429 ? t.auth.tooMany : t.auth.invalid);
    }
  };
  const onSubmit = handleSubmit((v) => signIn(v.email, v.password));

  const langButton = (
    <Button variant="ghost" size="sm" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}><Languages className="size-4" />{lang === 'ar' ? 'English' : 'العربية'}</Button>
  );

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden border-e border-white/5 bg-sidebar lg:block">
        {/* the sign itself: move over it, tap it */}
        <LedCross className="absolute inset-0 size-full touch-none" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-sidebar via-sidebar/85 to-transparent" />
        <div className="pointer-events-none relative flex h-full flex-col justify-between p-12">
          <div className="flex items-center gap-3">
            <CrossMark className="size-7 text-cross drop-shadow-[0_0_10px_var(--cross)]" />
            <p className="text-lg font-semibold text-white">{t.app.name}</p>
          </div>
          <div className="max-w-md">
            <p className="text-4xl font-semibold leading-tight text-white">{t.app.tagline}</p>
            <p className="mt-4 text-base leading-relaxed text-sidebar-foreground">{t.app.pitch}</p>
          </div>
        </div>
      </aside>

      <main className="flex flex-col px-6 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 lg:invisible">
            <CrossMark className="size-6 text-primary drop-shadow-[0_0_8px_var(--primary)]" />
            <p className="font-semibold">{t.app.name}</p>
          </div>
          {langButton}
        </div>
        <LedCross className="-mx-6 mt-4 h-44 w-[calc(100%+3rem)] touch-none sm:-mx-10 sm:w-[calc(100%+5rem)] lg:hidden" />
        <div className="fx-page mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-3xl font-semibold">{t.auth.title}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{t.auth.subtitle}</p>
          <form onSubmit={onSubmit} className="mt-7 space-y-4" noValidate>
            <Field label={t.auth.email} error={formState.errors.email?.message} htmlFor="email">
              <Input id="email" type="email" autoComplete="username" dir="ltr" autoFocus className="h-11 bg-card/70 transition-shadow focus-visible:shadow-[0_0_24px_-8px_var(--primary)]" {...register('email')} />
            </Field>
            <Field label={t.auth.password} error={formState.errors.password?.message} htmlFor="password">
              <Input id="password" type="password" autoComplete="current-password" dir="ltr" className="h-11 bg-card/70 transition-shadow focus-visible:shadow-[0_0_24px_-8px_var(--primary)]" {...register('password')} />
            </Field>
            {error && <p role="alert" className="rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={formState.isSubmitting}>{formState.isSubmitting && <Spinner />}{t.auth.submit}</Button>
          </form>
          {DEMO_MODE && (
            <section aria-labelledby="demo-h" className="mt-10 border-t pt-6">
              <h2 id="demo-h" className="font-medium">{t.demo.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t.demo.hint}</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((a) => (
                  <Button key={a.role} variant="outline" className="h-11 justify-start" disabled={formState.isSubmitting} onClick={() => signIn(a.email, DEMO_PASSWORD)}>{t.demo.roles[a.role]}</Button>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
