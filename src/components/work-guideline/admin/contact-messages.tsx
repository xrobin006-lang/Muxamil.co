"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CheckCircle2, Clock3, Mail, MailOpen, RefreshCw } from "lucide-react";
import { api } from "@/lib/wg/client";
import { useRoute } from "@/components/work-guideline/router";
import { Button } from "@/components/wg-ui/button";
import { Textarea } from "@/components/wg-ui/textarea";
import { ErrorState, LoadingBlock } from "@/components/work-guideline/ui-bits";
import { toast } from "sonner";

type ContactMessage = {
  id: string;
  userId: string | null;
  name: string;
  email: string;
  subject: string;
  message: string;
  isHandled: boolean;
  createdAt: string;
};

export function AdminContactMessages() {
  const { query } = useRoute();
  const focusedId = query.get("id") ?? "";
  const [messages, setMessages] = useState<ContactMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [replying, setReplying] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const suffix = focusedId ? `?id=${encodeURIComponent(focusedId)}` : "";
      const data = await api<{ messages: ContactMessage[] }>(`/api/admin/contact-messages${suffix}`);
      setMessages(data.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load support messages.");
    }
  }, [focusedId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setReplyDraft(""); }, [focusedId]);

  const focused = useMemo(
    () => messages?.find((message) => message.id === focusedId) ?? null,
    [messages, focusedId],
  );
  const openCount = messages?.filter((message) => !message.isHandled).length ?? 0;

  const setHandled = async (message: ContactMessage, isHandled: boolean) => {
    if (savingId) return;
    setSavingId(message.id);
    try {
      await api("/api/admin/contact-messages", {
        method: "PATCH",
        body: JSON.stringify({ id: message.id, isHandled }),
      });
      setMessages((current) => current?.map((item) => item.id === message.id ? { ...item, isHandled } : item) ?? current);
      toast.success(isHandled ? "Message marked as handled." : "Message moved back to the open queue.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update this message.");
    } finally {
      setSavingId(null);
    }
  };


  const sendReply = async (message: ContactMessage) => {
    const reply = replyDraft.trim();
    if (!message.userId || !reply || replying) return;
    setReplying(true);
    try {
      await api("/api/admin/contact-messages", {
        method: "PATCH",
        body: JSON.stringify({ id: message.id, reply }),
      });
      setMessages((current) => current?.map((item) => item.id === message.id ? { ...item, isHandled: true } : item) ?? current);
      setReplyDraft("");
      toast.success("Reply saved. The member has an in-app notification and device alert if enabled.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send this reply.");
    } finally {
      setReplying(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!messages) return <LoadingBlock label="Loading support messages…" />;

  const mailto = (message: ContactMessage) => {
    const subject = message.subject ? `Re: ${message.subject}` : "Re: Your Muxamil Work Hub message";
    return `mailto:${message.email}?subject=${encodeURIComponent(subject)}`;
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-primary">Work Hub Admin</p>
          <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-brand">Support messages</h1>
          <p className="mt-2 text-sm text-muted-foreground">Review incoming questions, reply inside Work Hub to signed-in members or by email, and track which messages have been handled.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">{openCount} awaiting response</span>
          <Button variant="outline" onClick={() => void load()}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
        </div>
      </header>

      {focused && (
        <section className="rounded-2xl border-2 border-primary/30 bg-primary/[0.04] p-4 shadow-sm sm:p-6" aria-labelledby="focused-message-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">Opened from notification</p>
            <span className={focused.isHandled ? "rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700" : "rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800"}>
              {focused.isHandled ? "Handled" : "Needs response"}
            </span>
          </div>
          <h2 id="focused-message-title" className="mt-3 text-lg font-bold text-brand">{focused.subject || "No subject"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{focused.name} · {focused.email} · {new Date(focused.createdAt).toLocaleString()}</p>
          <p className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-background p-4 text-sm leading-relaxed">{focused.message}</p>
          {focused.userId ? (
            <div className="mt-4 space-y-2 rounded-xl border border-border bg-background p-3 sm:p-4">
              <label htmlFor="work-hub-contact-reply" className="text-sm font-semibold text-brand">Reply inside Work Hub</label>
              <Textarea
                id="work-hub-contact-reply"
                value={replyDraft}
                onChange={(event) => setReplyDraft(event.target.value)}
                placeholder="Write the response for this member…"
                rows={4}
                maxLength={3000}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">The reply is saved in the member's Notifications and sent as a device alert when enabled.</p>
                <Button disabled={replying || !replyDraft.trim()} onClick={() => void sendReply(focused)}>
                  {replying ? "Sending…" : "Send reply"}
                </Button>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-muted-foreground">This message was sent without a signed-in Work Hub account. Use email reply to contact the sender.</p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={mailto(focused)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"><Mail className="h-4 w-4" />Reply by email<ArrowUpRight className="h-3.5 w-3.5" /></a>
            <Button variant="outline" disabled={savingId === focused.id} onClick={() => void setHandled(focused, !focused.isHandled)}>
              {focused.isHandled ? <><MailOpen className="mr-2 h-4 w-4" />Reopen</> : <><CheckCircle2 className="mr-2 h-4 w-4" />Mark handled</>}
            </Button>
          </div>
        </section>
      )}

      {messages.length === 0 ? (
        <div className="rounded-2xl border border-border bg-white p-10 text-center">
          <MailOpen className="mx-auto h-8 w-8 text-muted-foreground" />
          <h2 className="mt-3 font-semibold text-brand">No support messages yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">New contact messages will appear here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {messages.map((message) => (
            <article key={message.id} className={`rounded-2xl border bg-white p-4 shadow-sm sm:p-5 ${message.id === focusedId ? "border-primary/40 ring-1 ring-primary/20" : "border-border"}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="break-words font-semibold text-brand">{message.subject || "No subject"}</h2>
                    {message.isHandled ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Handled</span> : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">Awaiting response</span>}
                  </div>
                  <p className="mt-1 break-words text-xs text-muted-foreground">{message.name} · {message.email}</p>
                </div>
                <p className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground"><Clock3 className="h-3.5 w-3.5" />{new Date(message.createdAt).toLocaleString()}</p>
              </div>
              <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/85">{message.message}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <a href={mailto(message)} className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold text-primary hover:bg-accent"><Mail className="h-3.5 w-3.5" />Reply</a>
                <Button size="sm" variant="outline" disabled={savingId === message.id} onClick={() => void setHandled(message, !message.isHandled)}>
                  {message.isHandled ? "Reopen" : "Mark handled"}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
