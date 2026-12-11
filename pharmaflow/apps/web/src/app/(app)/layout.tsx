'use client';
import { Pill } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { AppShell } from '@/components/app-shell';
import { useAuth } from '@/lib/auth';

export default function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  useEffect(() => { if (!loading && !user) router.replace('/login'); }, [loading, user, router]);
  if (!user) {
    return <div className="flex min-h-screen items-center justify-center"><Pill className="size-8 animate-pulse text-primary" /></div>;
  }
  return <AppShell>{children}</AppShell>;
}
