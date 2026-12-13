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
      <aside className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-3">
          <CrossMark className="size-8 text-cross" />
          <p className="text-lg font-semibold text-white">{t.app.name}</p>
        </div>
        <div className="max-w-md">
          <p className="text-4xl font-semibold leading-tight text-white">{t.app.tagline}</p>
          <p className="mt-4 text-base leading-relaxed text-sidebar-muted">{t.app.pitch}</p>
        </div>
        {/* The cross again, very large and faint, as the panel's only ornament. */}
        <CrossMark className="pointer-events-none absolute -bottom-24 -end-24 size-96 text-white/[0.04]" />
        <span />
      </aside>

      <main className="flex flex-col px-6 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 lg:invisible">
            <CrossMark className="size-6 text-primary" />
            <p className="font-semibold">{t.app.name}</p>
          </div>
          {langButton}
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-semibold">{t.auth.title}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{t.auth.subtitle}</p>
          <form onSubmit={onSubmit} className="mt-7 space-y-4" noValidate>
            <Field label={t.auth.email} error={formState.errors.email?.message} htmlFor="email">
              <Input id="email" type="email" autoComplete="username" dir="ltr" autoFocus className="h-10 bg-card" {...register('email')} />
            </Field>
            <Field label={t.auth.password} error={formState.errors.password?.message} htmlFor="password">
              <Input id="password" type="password" autoComplete="current-password" dir="ltr" className="h-10 bg-card" {...register('password')} />
            </Field>
            {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={formState.isSubmitting}>{formState.isSubmitting && <Spinner />}{t.auth.submit}</Button>
          </form>
          {DEMO_MODE && (
            <section aria-labelledby="demo-h" className="mt-10 border-t pt-6">
              <h2 id="demo-h" className="font-medium">{t.demo.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t.demo.hint}</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((a) => (
                  <Button key={a.role} variant="outline" className="h-10 justify-start bg-card" disabled={formState.isSubmitting} onClick={() => signIn(a.email, DEMO_PASSWORD)}>{t.demo.roles[a.role]}</Button>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
