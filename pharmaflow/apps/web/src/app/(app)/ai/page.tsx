'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Database, MessageSquarePlus, Send, ShieldAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader, RequirePermission, Spinner, errMsg } from '@/components/app';
import { DataView } from '@/components/data-view';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

type ToolRun = { tool: string; input: unknown; data?: unknown; error?: string };
type Msg = { role: 'USER' | 'ASSISTANT'; content: string; toolRuns?: ToolRun[] };
type ChatResp = { configured: boolean; conversationId: string | null; answer: string; toolRuns: ToolRun[] };

function Verified({ runs }: { runs: ToolRun[] }) {
  const { t } = useI18n();
  if (!runs.length) return null;
  return (
    <div className="mt-2 space-y-2 rounded-md border border-primary/30 bg-primary/5 p-2">
      <p className="flex items-center gap-1 text-xs font-semibold text-primary"><Database className="size-3.5" />{t.ai.verified}</p>
      {runs.map((r, i) => (
        <details key={i} open={i === 0}>
          <summary className="cursor-pointer text-xs font-medium">{t.ai.tools[r.tool] ?? r.tool}</summary>
          <div className="mt-1">{r.error ? <p className="text-xs text-destructive">{t.ai.toolError}: {r.error}</p> : <DataView data={r.data} />}</div>
        </details>
      ))}
    </div>
  );
}

export default function AiPage() {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [quick, setQuick] = useState<ToolRun | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const status = useQuery({ queryKey: ['ai', 'status'], queryFn: () => api<{ configured: boolean; provider: string }>('/ai/status') });
  const tools = useQuery({ queryKey: ['ai', 'tools'], queryFn: () => api<{ name: string }[]>('/ai/tools') });
  const convs = useQuery({ queryKey: ['ai', 'conversations'], queryFn: () => api<{ id: string; title: string; updatedAt: string }[]>('/ai/conversations'), enabled: !!status.data?.configured });
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  const chat = useMutation({
    mutationFn: (message: string) => api<ChatResp>('/ai/chat', { body: { message, conversationId: conversationId ?? undefined } }),
    onMutate: (message) => setMessages((m) => [...m, { role: 'USER', content: message }]),
    onSuccess: (r) => { setConversationId(r.conversationId); setMessages((m) => [...m, { role: 'ASSISTANT', content: r.answer, toolRuns: r.toolRuns }]); qc.invalidateQueries({ queryKey: ['ai', 'conversations'] }); },
    onError: (e) => { toast.error(errMsg(e, t.common.error)); setMessages((m) => m.slice(0, -1)); },
  });
  const runTool = useMutation({
    mutationFn: (name: string) => api<ToolRun>(`/ai/tools/${name}`, { body: {} }),
    onSuccess: setQuick, onError: (e) => toast.error(errMsg(e, t.common.error)),
  });
  const open = async (id: string) => {
    try {
      const c = await api<{ id: string; messages: { role: Msg['role']; content: string; toolData: ToolRun[] | null }[] }>(`/ai/conversations/${id}`);
      setConversationId(c.id);
      setMessages(c.messages.map((m) => ({ role: m.role, content: m.content, toolRuns: m.toolData ?? undefined })));
    } catch (e) { toast.error(errMsg(e, t.common.error)); }
  };
  const send = (msg: string) => { const m = msg.trim(); if (m && !chat.isPending) { chat.mutate(m); setText(''); } };
  const configured = status.data?.configured;

  return (
    <RequirePermission perm="ai.use">
      <PageHeader title={t.ai.title} description={t.ai.disclaimer} />
      {status.data && !configured && (
        <div role="status" className="mb-4 flex gap-3 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
          <ShieldAlert className="size-5 shrink-0 text-warning" />
          <div><p className="font-semibold">{t.ai.notConfigured}</p><p className="text-muted-foreground">{t.ai.notConfiguredHint}</p></div>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <Card className="flex min-h-[28rem] flex-col">
          <CardContent className="flex flex-1 flex-col gap-3">
            <div className="flex-1 space-y-3 overflow-y-auto">
              {!messages.length && (
                <div className="flex flex-col items-center gap-3 py-8 text-center text-muted-foreground">
                  <Bot className="size-10" />
                  <div className="flex flex-wrap justify-center gap-2">
                    {t.ai.suggestions.map((s) => <Button key={s} variant="outline" size="sm" className="h-auto whitespace-normal py-1.5" disabled={!configured || chat.isPending} onClick={() => send(s)}>{s}</Button>)}
                  </div>
                </div>
              )}
              {messages.map((m, i) => (
                <div key={i} className={m.role === 'USER' ? 'flex justify-end' : ''}>
                  <div className={`max-w-[90%] rounded-lg px-3 py-2 text-sm ${m.role === 'USER' ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
                    {m.role === 'ASSISTANT' && <p className="mb-1 text-xs font-semibold text-muted-foreground">{t.ai.interpretation}</p>}
                    <p className="whitespace-pre-wrap">{m.content}</p>
                    {m.toolRuns && <Verified runs={m.toolRuns} />}
                  </div>
                </div>
              ))}
              {chat.isPending && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner />{t.ai.thinking}</p>}
              <div ref={endRef} />
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
              <Textarea aria-label={t.ai.placeholder} className="min-h-10 flex-1 resize-none" rows={1} maxLength={2000} placeholder={t.ai.placeholder} value={text} disabled={!configured}
                onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text); } }} />
              <Button type="submit" size="icon" aria-label={t.ai.send} disabled={!configured || !text.trim() || chat.isPending}><Send className="size-4 rtl:-scale-x-100" /></Button>
            </form>
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-sm">{t.ai.quick}</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {tools.data?.filter((x) => x.name !== 'search_products').map((x) => (
                <Button key={x.name} size="sm" variant="secondary" disabled={runTool.isPending} onClick={() => runTool.mutate(x.name)}>{t.ai.tools[x.name] ?? x.name}</Button>
              ))}
            </CardContent>
          </Card>
          {configured && <Card>
            <CardHeader className="flex-row items-center justify-between"><CardTitle className="text-sm">{t.ai.conversations}</CardTitle>
              <Button size="sm" variant="ghost" onClick={() => { setConversationId(null); setMessages([]); }}><MessageSquarePlus className="size-4" />{t.ai.newChat}</Button></CardHeader>
            <CardContent className="space-y-1">{convs.data?.map((c) => (
              <button key={c.id} onClick={() => open(c.id)} className={`block w-full truncate rounded px-2 py-1 text-start text-sm hover:bg-accent ${c.id === conversationId ? 'bg-accent' : ''}`}>
                {c.title}<span className="block text-xs text-muted-foreground">{dateTime(c.updatedAt, lang)}</span>
              </button>
            ))}</CardContent>
          </Card>}
        </div>
      </div>
      {quick && (
        <Card className="mt-4">
          <CardHeader className="flex-row items-center justify-between"><CardTitle className="flex items-center gap-2 text-sm"><Database className="size-4 text-primary" />{t.ai.verified} · {t.ai.tools[quick.tool] ?? quick.tool}</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setQuick(null)}>{t.common.close}</Button></CardHeader>
          <CardContent><DataView data={quick.data} /></CardContent>
        </Card>
      )}
    </RequirePermission>
  );
}
