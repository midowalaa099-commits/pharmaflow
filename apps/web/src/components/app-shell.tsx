'use client';
import type { Permission } from '@pharmaflow/shared';
import {
  BarChart3, Bot, Boxes, CalendarClock, CornerDownLeft, LayoutDashboard, Languages, LogOut, Menu, Search, Package, Receipt, Settings, ShoppingCart, Tags, Truck, Undo2, Users, ArrowLeftRight, Layers, FileText,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CrossMark } from '@/components/cross-mark';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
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

  // One highlight glides to whichever link you point at, then settles back on the current page.
  const navRef = useRef<HTMLElement>(null);
  const links = useRef(new Map<string, HTMLAnchorElement>());
  const [hover, setHover] = useState<string | null>(null);
  const [box, setBox] = useState<{ top: number; height: number } | null>(null);
  const target = hover ?? active;
  useLayoutEffect(() => {
    const el = target ? links.current.get(target) : undefined, nav = navRef.current;
    // Measure against the whole nav, not the link's own section, so the highlight lands on the link.
    setBox(el && nav ? { top: el.getBoundingClientRect().top - nav.getBoundingClientRect().top, height: el.offsetHeight } : null);
  }, [target, pathname]);

  return (
    <nav ref={navRef} className="relative flex flex-col gap-5 px-3 pb-6 pt-2" onPointerLeave={() => setHover(null)}>
      <span aria-hidden="true"
        className={cn('pointer-events-none absolute inset-x-3 rounded-md bg-sidebar-active transition-[transform,height,opacity] duration-500 ease-[var(--ease-out-expo)]',
          'before:absolute before:inset-y-2 before:start-0 before:w-[3px] before:rounded-full before:bg-cross before:shadow-[0_0_12px_var(--cross)] before:transition-opacity',
          hover && hover !== active ? 'opacity-60 before:opacity-0' : 'opacity-100', !box && 'opacity-0')}
        style={{ top: 0, height: box?.height ?? 0, transform: `translateY(${box?.top ?? 0}px)` }} />
      {sections.map((s, idx) => {
        const items = s.items.filter((i) => can(i.perm));
        if (!items.length) return null;
        return (
          <div key={idx} className="relative">
            {s.title && <p className="mb-1.5 px-3 text-xs text-sidebar-muted">{s.title}</p>}
            {items.map((i) => {
              const on = active === i.href;
              return (
                <Link key={i.href} href={i.href} onClick={onNavigate}
                  ref={(el) => { if (el) links.current.set(i.href, el); else links.current.delete(i.href); }}
                  onPointerEnter={() => setHover(i.href)} onFocus={() => setHover(i.href)} onBlur={() => setHover(null)}
                  className={cn('relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-cross',
                    on ? 'font-medium text-white' : target === i.href ? 'text-white' : 'text-sidebar-foreground')}
                  aria-current={on ? 'page' : undefined}>
                  <i.icon className={cn('size-4 shrink-0 transition-colors duration-300', on ? 'text-cross drop-shadow-[0_0_6px_var(--cross)]' : target === i.href ? 'text-white' : 'text-sidebar-muted')} />{i.label}
                </Link>
              );
            })}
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
      <CrossMark className="size-7 shrink-0 text-cross drop-shadow-[0_0_10px_var(--cross)]" />
      <div className="min-w-0">
        <p className="text-base font-semibold leading-tight text-white">{t.app.name}</p>
        <p className="truncate text-xs text-sidebar-muted">{lang === 'en' ? user?.pharmacy.nameEn ?? user?.pharmacy.name : user?.pharmacy.name}</p>
      </div>
    </div>
  );
}

/** Ctrl+K / ⌘K: type part of a page name and press Enter to go there. */
function QuickJump() {
  const { t } = useI18n();
  const { can } = useAuth();
  const router = useRouter();
  const items = useNav().flatMap((s) => s.items.map((i) => ({ ...i, section: s.title }))).filter((i) => can(i.perm));
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const found = useMemo(() => items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase())), [items, q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { setSel(0); }, [q, open]);
  useEffect(() => { if (!open) setQ(''); }, [open]);

  const go = (href: string) => { setOpen(false); router.push(href); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, found.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
    if (e.key === 'Enter' && found[sel]) { e.preventDefault(); go(found[sel].href); }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="group flex h-9 min-w-0 items-center gap-2 rounded-md border bg-card/60 px-3 text-sm text-muted-foreground transition-[border-color,box-shadow,color] hover:border-primary/50 hover:text-foreground hover:shadow-[0_0_20px_-6px_var(--primary)] sm:w-72">
        <Search className="size-4 shrink-0" /><span className="hidden truncate sm:inline">{t.jump.open}</span>
        <kbd className="ms-auto hidden rounded border px-1.5 text-[11px] sm:inline" dir="ltr">Ctrl K</kbd>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="top-[18%] translate-y-0 gap-0 overflow-hidden border-primary/25 bg-popover/95 p-0 shadow-[0_0_60px_-12px_var(--primary)] backdrop-blur-xl sm:max-w-xl">
          <DialogTitle className="sr-only">{t.jump.open}</DialogTitle>
          <div className="flex items-center gap-3 border-b px-4">
            <Search className="size-5 text-primary" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={t.jump.placeholder}
              role="combobox" aria-expanded="true" aria-controls="jump-list" aria-activedescendant={found[sel] ? `jump-${sel}` : undefined}
              className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground" />
          </div>
          <ul id="jump-list" role="listbox" className="max-h-80 overflow-y-auto p-2">
            {found.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">{t.jump.empty}</li>}
            {found.map((i, n) => (
              <li key={i.href} id={`jump-${n}`} role="option" aria-selected={n === sel}
                onPointerEnter={() => setSel(n)} onClick={() => go(i.href)}
                className={cn('flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors', n === sel ? 'bg-accent text-accent-foreground' : 'text-foreground/85')}>
                <i.icon className={cn('size-4', n === sel ? 'text-primary' : 'text-muted-foreground')} />
                <span className="flex-1">{i.label}</span>
                {i.section && <span className="text-xs text-muted-foreground">{i.section}</span>}
                {n === sel && <CornerDownLeft className="size-3.5 text-primary" />}
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { t, lang, setLang } = useI18n();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto border-e border-white/5 bg-sidebar lg:block no-print">
        <Brand />
        <NavLinks />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b bg-background/70 px-4 backdrop-blur-xl sm:px-6 no-print">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild><Button variant="ghost" size="icon" className="lg:hidden" aria-label="menu"><Menu className="size-5" /></Button></SheetTrigger>
            <SheetContent side={lang === 'ar' ? 'right' : 'left'} className="w-72 overflow-y-auto border-0 bg-sidebar p-0 text-sidebar-foreground">
              <SheetTitle className="sr-only">{t.app.name}</SheetTitle>
              <Brand />
              <NavLinks onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <QuickJump />
          <div className="flex-1" />
          <Button variant="ghost" size="sm" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} aria-label={t.settings.language}>
            <Languages className="size-4" /><span className="hidden sm:inline">{lang === 'ar' ? 'English' : 'العربية'}</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="gap-2">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground shadow-[0_0_14px_-2px_var(--primary)]">{user?.name.slice(0, 1)}</span>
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
        {DEMO_MODE && <p role="note" className="border-b border-warning/25 bg-warning/10 px-4 py-2 text-center text-sm text-warning sm:px-6 no-print">{t.demo.banner}</p>}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {/* keyed by path so each page plays its reveal once */}
          <div key={pathname} className="fx-page">{children}</div>
        </main>
      </div>
    </div>
  );
}
