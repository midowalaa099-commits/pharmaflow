'use client';
import { PERMISSIONS, type Permission } from '@pharmaflow/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Can, ConfirmButton, EmptyState, ErrorState, Field, NativeSelect, PageHeader, RequirePermission, Spinner, TableSkeleton, errMsg } from '@/components/app';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Employee, Role } from '@/lib/types';

function UserDialog({ user, roles, onClose }: { user?: Employee; roles: Role[]; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [v, setV] = useState({ name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? '', roleId: user?.role.id ?? '', password: '' });
  const save = useMutation({
    mutationFn: () => {
      const body = { name: v.name, email: v.email, phone: v.phone || undefined, roleId: v.roleId, password: v.password || undefined };
      return user ? api(`/users/${user.id}`, { method: 'PATCH', body }) : api('/users', { body });
    },
    onSuccess: () => { toast.success(t.common.saved); qc.invalidateQueries({ queryKey: ['users'] }); qc.invalidateQueries({ queryKey: ['roles'] }); onClose(); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const ok = v.name.trim().length >= 2 && /\S+@\S+\.\S+/.test(v.email) && v.roleId && (user ? !v.password || v.password.length >= 8 : v.password.length >= 8);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{user ? t.common.edit : t.employees.new}</DialogTitle></DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok) save.mutate(); }}>
          <Field label={t.common.name} htmlFor="u-name"><Input id="u-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label={t.auth.email} htmlFor="u-email"><Input id="u-email" type="email" dir="ltr" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
          <Field label={t.common.phone} htmlFor="u-phone"><Input id="u-phone" dir="ltr" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
          <Field label={t.employees.role} htmlFor="u-role"><NativeSelect id="u-role" value={v.roleId} onChange={(e) => setV({ ...v, roleId: e.target.value })}>
            <option value="">—</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </NativeSelect></Field>
          <Field label={user ? t.employees.resetPassword : t.auth.password} htmlFor="u-pw" hint={t.auth.minPassword}><Input id="u-pw" type="password" autoComplete="new-password" dir="ltr" value={v.password} placeholder={user ? t.common.optional : ''} onChange={(e) => setV({ ...v, password: e.target.value })} /></Field>
          <DialogFooter><Button type="submit" disabled={!ok || save.isPending}>{save.isPending && <Spinner />}{t.common.save}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RoleEditor({ role }: { role: Role }) {
  const { t } = useI18n();
  const { can, user } = useAuth();
  const qc = useQueryClient();
  const [perms, setPerms] = useState<Set<Permission>>(new Set(role.permissions));
  const locked = role.key === 'OWNER' || !can('employees.manage');
  const mine = new Set(user?.permissions ?? []);
  const groups = PERMISSIONS.reduce<Record<string, Permission[]>>((a, p) => { const g = p.split('.')[0]; (a[g] ??= []).push(p); return a; }, {});
  const save = useMutation({
    mutationFn: () => api(`/roles/${role.id}/permissions`, { method: 'PUT', body: { permissions: [...perms] } }),
    onSuccess: () => { toast.success(t.common.saved); qc.invalidateQueries({ queryKey: ['roles'] }); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle className="text-base">{role.name} <span className="text-xs font-normal text-muted-foreground ltr-nums">({role.userCount} {t.employees.usersCount})</span></CardTitle>
        {role.key === 'OWNER' ? <span className="flex items-center gap-1 text-xs text-muted-foreground"><Lock className="size-3.5" />{t.employees.ownerLocked}</span>
          : !locked && <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>{t.employees.savePermissions}</Button>}
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(groups).map(([g, ps]) => (
          <fieldset key={g} className="rounded-md border p-2">
            <legend className="px-1 text-xs font-semibold">{g}</legend>
            {ps.map((p) => (
              <label key={p} className="flex items-center gap-2 py-0.5 text-sm" dir="ltr">
                <input type="checkbox" className="size-4 accent-primary" checked={role.key === 'OWNER' || perms.has(p)} disabled={locked || !mine.has(p)}
                  onChange={(e) => setPerms((s) => { const n = new Set(s); if (e.target.checked) n.add(p); else n.delete(p); return n; })} />
                <span className="font-mono text-xs">{p}</span>
              </label>
            ))}
          </fieldset>
        ))}
      </CardContent>
    </Card>
  );
}

export default function EmployeesPage() {
  const { t, lang } = useI18n();
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<Employee[]>('/users') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<Role[]>('/roles') });
  const toggle = useMutation({
    mutationFn: (u: Employee) => api(`/users/${u.id}`, { method: 'PATCH', body: { isActive: !u.isActive } }),
    onSuccess: () => { toast.success(t.common.saved); qc.invalidateQueries({ queryKey: ['users'] }); },
    onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  return (
    <RequirePermission perm="employees.view">
      <PageHeader title={t.employees.title} actions={<Can perm="employees.manage"><Button size="sm" disabled={!roles.data} onClick={() => setEditing('new')}><Plus className="size-4" />{t.employees.new}</Button></Can>} />
      <Tabs defaultValue="users">
        <TabsList className="mb-4"><TabsTrigger value="users">{t.employees.users}</TabsTrigger><TabsTrigger value="roles">{t.employees.roles}</TabsTrigger></TabsList>
        <TabsContent value="users">
          <Card className="gap-0 py-0">
            {users.error ? <ErrorState error={users.error} /> : !users.data ? <TableSkeleton /> : !users.data.length ? <EmptyState /> : <div className="overflow-x-auto"><Table>
              <TableHeader><TableRow><TableHead>{t.common.name}</TableHead><TableHead>{t.auth.email}</TableHead><TableHead>{t.employees.role}</TableHead><TableHead>{t.common.status}</TableHead><TableHead>{t.employees.lastLogin}</TableHead><TableHead className="w-44" /></TableRow></TableHeader>
              <TableBody>{users.data.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="font-medium">{u.name}</TableCell>
                  <TableCell dir="ltr" className="text-start">{u.email}</TableCell>
                  <TableCell><Badge variant="outline">{u.role.name}</Badge></TableCell>
                  <TableCell><Badge variant={u.isActive ? 'default' : 'secondary'}>{u.isActive ? t.common.active : t.common.inactive}</Badge></TableCell>
                  <TableCell className="text-sm text-muted-foreground">{u.lastLoginAt ? dateTime(u.lastLoginAt, lang) : '—'}</TableCell>
                  <TableCell className="text-end"><Can perm="employees.manage">{u.id !== me?.id && (u.role.key !== 'OWNER' || me?.roleKey === 'OWNER') && <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" disabled={!roles.data} onClick={() => setEditing(u)}>{t.common.edit}</Button>
                    <ConfirmButton size="sm" variant="ghost" destructive={u.isActive} title={u.isActive ? t.employees.deactivate : t.employees.activate} description={u.name} onConfirm={() => toggle.mutate(u)}>{u.isActive ? t.employees.deactivate : t.employees.activate}</ConfirmButton>
                  </div>}</Can></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table></div>}
          </Card>
        </TabsContent>
        <TabsContent value="roles" className="space-y-4">
          {roles.error ? <ErrorState error={roles.error} /> : !roles.data ? <TableSkeleton /> : roles.data.map((r) => <RoleEditor key={r.id + r.permissions.join()} role={r} />)}
        </TabsContent>
      </Tabs>
      {editing && roles.data && <UserDialog user={editing === 'new' ? undefined : editing} roles={roles.data.filter((r) => r.key !== 'OWNER' || me?.roleKey === 'OWNER')} onClose={() => setEditing(null)} />}
    </RequirePermission>
  );
}
