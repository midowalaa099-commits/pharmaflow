'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '@pharmaflow/shared';
import { Languages, Pill } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Field, Spinner } from '@/components/app';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-accent/40 to-background p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2">
          <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Pill className="size-5" /></span>
          <div><p className="text-lg font-semibold leading-tight">{t.app.name}</p><p className="text-xs text-muted-foreground">{t.app.tagline}</p></div>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>{t.auth.title}</CardTitle>
            <CardDescription>{t.auth.subtitle}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              <Field label={t.auth.email} error={formState.errors.email?.message} htmlFor="email">
                <Input id="email" type="email" autoComplete="username" dir="ltr" autoFocus {...register('email')} />
              </Field>
              <Field label={t.auth.password} error={formState.errors.password?.message} htmlFor="password">
                <Input id="password" type="password" autoComplete="current-password" dir="ltr" {...register('password')} />
              </Field>
              {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
              <Button type="submit" className="w-full" disabled={formState.isSubmitting}>{formState.isSubmitting && <Spinner />}{t.auth.submit}</Button>
            </form>
          </CardContent>
        </Card>
        {DEMO_MODE && (
          <Card className="mt-4">
            <CardHeader>
              <CardTitle>{t.demo.title}</CardTitle>
              <CardDescription>{t.demo.hint}</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((a) => (
                <Button key={a.role} variant="outline" disabled={formState.isSubmitting} onClick={() => signIn(a.email, DEMO_PASSWORD)}>{t.demo.roles[a.role]}</Button>
              ))}
            </CardContent>
          </Card>
        )}
        <div className="mt-4 text-center">
          <Button variant="ghost" size="sm" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}><Languages className="size-4" />{lang === 'ar' ? 'English' : 'العربية'}</Button>
        </div>
      </div>
    </div>
  );
}
