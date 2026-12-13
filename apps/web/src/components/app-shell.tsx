'use client';
import type { Permission } from '@pharmaflow/shared';
import {
  BarChart3, Bot, Boxes, CalendarClock, LayoutDashboard, Languages, LogOut, Menu, Package, Receipt, Settings, ShoppingCart, Tags, Truck, Undo2, Users, ArrowLeftRight, Layers, FileText,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { CrossMark } from '@/components/cross-mark';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { DEMO_MODE } from '@/lib/demo';
import { cn } from '@/lib/utils';

interface NavItem { href: string; label: string; icon: React.ComponentType<{ className?: string }>; perm: Permission }

function useNav() {
  const { t } = useI18n();
  const sections: { title: string; items: NavItem[] }[] = [
    { title: '', items: [{ href: '/dashboard', label: t.nav.dashboard, icon: LayoutDashboard, perm: 'dashboard.view' }] },
    { title: t.nav.sectionSell, items: [
      { href: '/pos', label: t.nav.pos, icon: ShoppingCart, perm: 'sales.create' },
      { href: '/sales', label: t.nav.sales, icon: Receipt, perm: 'sales.view' },
      { href: '/returns', label: t.nav.returns, icon: Undo2, perm: 'returns.view' },
    ] },
    { title: t.nav.sectionStock, items: [
      { href: '/products', label: t.nav.products, icon: Package, perm: 'products.view' },
      { href: '/categories', label: t.nav.categories, icon: Tags, perm: 'categories.manage' },
      { href: '/inventory', label: t.nav.inventory, icon: Boxes, perm: 'inventory.view' },
      { href: '/inventory/batches', label: t.nav.batches, icon: Layers, perm: 'inventory.view' },
      { href: '/inventory/movements', label: t.nav.movements, icon: ArrowLeftRight, perm: 'inventory.view' },
      { href: '/expiry', label: t.nav.expiry, icon: CalendarClock, perm: 'inventory.view' },
    ] },
    { title: t.nav.sectionBuy, items: [
      { href: '/suppliers', label: t.nav.suppliers, icon: Truck, perm: 'suppliers.view' },
      { href: '/purchases', label: t.nav.purchases, icon: FileText, perm: 'purchases.view' },
    ] },
    { title: t.nav.sectionInsights, items: [
      { href: '/reports', label: t.nav.reports, icon: BarChart3, perm: 'reports.view' },
      { href: '/ai', label: t.nav.ai, icon: Bot, perm: 'ai.use' },
    ] },
    { title: t.nav.sectionAdmin, items: [
      { href: '/employees', label: t.nav.employees, icon: Users, perm: 'employees.view' },
      { href: '/settings', label: t.nav.settings, icon: Settings, perm: 'dashboard.view' },
    ] },
  ];
  return sections;
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { can } = useAuth();
  const sections = useNav();
  // The most specific matching href is active (so /inventory/batches doesn't also light /inventory).
  const all = sections.flatMap((s) => s.items).filter((i) => pathname === i.href || pathname.startsWith(i.href + '/'));
  const active = all.sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav className="flex flex-col gap-5 px-3 pb-6 pt-2">
      {sections.map((s, idx) => {
        const items = s.items.filter((i) => can(i.perm));
        if (!items.length) return null;
        return (
          <div key={idx}>
            {s.title && <p className="mb-1.5 px-3 text-xs text-sidebar-muted">{s.title}</p>}
            {items.map((i) => (
              <Link key={i.href} href={i.href} onClick={onNavigate}
                className={cn(
                  'relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-sidebar-active/70 hover:text-white focus-visible:outline-2 focus-visible:outline-cross',
                  active === i.href
                    ? 'bg-sidebar-active font-medium text-white before:absolute before:inset-y-2 before:start-0 before:w-[3px] before:rounded-full before:bg-cross'
                    : 'text-sidebar-foreground',
                )}
                aria-current={active === i.href ? 'page' : undefined}>
                <i.icon className={cn('size-4 shrink-0', active === i.href ? 'text-cross' : 'text-sidebar-muted')} />{i.label}
              </Link>
            ))}
          </div>
        );
      })}
    </nav>
  );
}

function Brand() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  return (
    <div className="flex items-center gap-3 px-6 pb-5 pt-6">
      <CrossMark className="size-7 shrink-0 text-cross" />
      <div className="min-w-0">
        <p className="text-base font-semibold leading-tight text-white">{t.app.name}</p>
        <p className="truncate text-xs text-sidebar-muted">{lang === 'en' ? user?.pharmacy.nameEn ?? user?.pharmacy.name : user?.pharmacy.name}</p>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { t, lang, setLang } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto bg-sidebar lg:block no-print">
        <Brand />
        <NavLinks />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur sm:px-6 no-print">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild><Button variant="ghost" size="icon" className="lg:hidden" aria-label="menu"><Menu className="size-5" /></Button></SheetTrigger>
            <SheetContent side={lang === 'ar' ? 'right' : 'left'} className="w-72 overflow-y-auto border-0 bg-sidebar p-0 text-sidebar-foreground">
              <SheetTitle className="sr-only">{t.app.name}</SheetTitle>
              <Brand />
              <NavLinks onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <div className="flex-1" />
          <Button variant="ghost" size="sm" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} aria-label={t.settings.language}>
            <Languages className="size-4" />{lang === 'ar' ? 'English' : 'العربية'}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="gap-2">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{user?.name.slice(0, 1)}</span>
                <span className="hidden sm:inline">{user?.name}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel className="font-normal"><p className="text-sm">{user?.name}</p><p className="text-xs text-muted-foreground">{user?.email}</p></DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild><Link href="/settings"><Settings />{t.nav.settings}</Link></DropdownMenuItem>
              <DropdownMenuItem onClick={logout}><LogOut />{t.nav.logout}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        {DEMO_MODE && <p role="note" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900 sm:px-6 no-print">{t.demo.banner}</p>}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
