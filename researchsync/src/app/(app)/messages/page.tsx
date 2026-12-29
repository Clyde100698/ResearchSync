"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, FileText, MessagesSquare, Paperclip, Send, X } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { Avatar, Empty, ErrorNote, PageHeader, Spinner, timeAgo } from "@/components/ui";
import type { Advisement, Message } from "@/lib/types";

type Convo = Advisement & { last?: Message; unread: number };

export default function MessagesPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Messages />
    </Suspense>
  );
}

function Messages() {
  const { profile, supabase, people, loadPeople } = useSession();
  const params = useSearchParams();
  const [convos, setConvos] = useState<Convo[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const otherId = useCallback((a: Advisement) => (a.student_id === profile.id ? a.adviser_id : a.student_id), [profile.id]);

  const loadConvos = useCallback(async () => {
    const { data: advs } = await supabase
      .from("advisements")
      .select("*")
      .or(`student_id.eq.${profile.id},adviser_id.eq.${profile.id}`)
      .order("is_active", { ascending: false });
    const list = (advs ?? []) as Advisement[];
    await loadPeople(list.map(otherId));
    const withLast = await Promise.all(
      list.map(async (a) => {
        const [{ data: last }, { count }] = await Promise.all([
          supabase.from("messages").select("*").eq("advisement_id", a.id).order("created_at", { ascending: false }).limit(1),
          supabase
            .from("messages")
            .select("id", { count: "exact", head: true })
            .eq("advisement_id", a.id)
            .is("read_at", null)
            .neq("sender_id", profile.id),
        ]);
        return { ...a, last: (last?.[0] as Message) ?? undefined, unread: count ?? 0 };
      }),
    );
    withLast.sort((x, y) => (y.last?.created_at ?? y.created_at).localeCompare(x.last?.created_at ?? x.created_at));
    setConvos(withLast);
    return withLast;
  }, [supabase, profile.id, loadPeople, otherId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request resolves
    loadConvos().then((list) => {
      const want = params.get("with");
      const pick = (want && list.find((c) => otherId(c) === want)) || (list.length === 1 ? list[0] : null);
      if (pick) setActiveId(pick.id);
    });
  }, [loadConvos, params, otherId]);

  useEffect(() => {
    const ch = supabase
      .channel("messages-list")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => loadConvos())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, loadConvos]);

  const active = convos?.find((c) => c.id === activeId) ?? null;

  return (
    <>
      <PageHeader
        title="Messages"
        hint={profile.role === "student" ? "Talk with your research adviser. Everything here is kept in the activity log." : "Conversations with your advisees."}
      />
      {!convos ? (
        <Spinner />
      ) : convos.length === 0 ? (
        <Empty
          icon={<MessagesSquare size={20} />}
          title="No conversations yet"
          text={profile.role === "student" ? "Once you have an adviser, you can message them here." : "You have no assigned advisees yet."}
        />
      ) : (
        <div className="card grid h-[calc(100vh-190px)] min-h-[480px] overflow-hidden md:grid-cols-[280px_1fr]">
          <ul className={`overflow-y-auto border-gray-200 md:border-r ${active ? "hidden md:block" : ""}`}>
            {convos.map((c) => {
              const other = people[otherId(c)];
              return (
                <li key={c.id}>
                  <button
                    onClick={() => setActiveId(c.id)}
                    className={`flex w-full items-center gap-3 border-b border-gray-100 px-3 py-3 text-left ${c.id === activeId ? "bg-primary-soft" : "hover:bg-paper"}`}
                  >
                    <Avatar name={other?.full_name ?? "?"} tone={profile.role === "student" ? "bg-primary-100" : "bg-sky"} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-bold">{other?.full_name ?? "…"}</p>
                        {c.last && <span className="shrink-0 text-[10px] text-mute">{timeAgo(c.last.created_at)}</span>}
                      </div>
                      <p className="truncate text-xs text-mute">
                        {!c.is_active ? "Past adviser · " : ""}
                        {c.last ? (c.last.body || `📎 ${c.last.attachment_name}`) : "No messages yet"}
                      </p>
                    </div>
                    {c.unread > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-bold text-white">{c.unread}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {active ? (
            <Thread key={active.id} convo={active} otherName={people[otherId(active)]?.full_name ?? ""} onBack={() => setActiveId(null)} onRead={loadConvos} />
          ) : (
            <div className="hidden place-items-center text-sm text-mute md:grid">Choose a conversation</div>
          )}
        </div>
      )}
    </>
  );
}

function Thread({ convo, otherName, onBack, onRead }: { convo: Convo; otherName: string; onBack: () => void; onRead: () => void }) {
  const { profile, supabase } = useSession();
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const markRead = useCallback(async () => {
    await supabase
      .from("messages")
      .update({ read_at: new Date().toISOString() })
      .eq("advisement_id", convo.id)
      .is("read_at", null)
      .neq("sender_id", profile.id);
    window.dispatchEvent(new Event("rs:refresh-badges"));
    onRead();
  }, [supabase, convo.id, profile.id, onRead]);

  useEffect(() => {
    supabase
      .from("messages")
      .select("*")
      .eq("advisement_id", convo.id)
      .order("created_at")
      .then(({ data }) => {
        setMsgs((data ?? []) as Message[]);
        if (convo.unread) markRead();
      });
    const ch = supabase
      .channel(`thread-${convo.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `advisement_id=eq.${convo.id}` },
        (payload) => {
          const m = payload.new as Message;
          setMsgs((prev) => (prev?.some((x) => x.id === m.id) ? prev : [...(prev ?? []), m]));
          if (m.sender_id !== profile.id) markRead();
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convo.id]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs?.length]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() && !file) return;
    setBusy(true);
    setError("");
    let attachment_path: string | null = null;
    let attachment_name: string | null = null;
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        setBusy(false);
        return setError("File is larger than 10 MB.");
      }
      const safe = file.name.replace(/[^\w.\- ]+/g, "_");
      attachment_path = `${convo.id}/${crypto.randomUUID()}-${safe}`;
      attachment_name = file.name;
      const { error } = await supabase.storage.from("attachments").upload(attachment_path, file);
      if (error) {
        setBusy(false);
        return setError(error.message);
      }
    }
    const { data, error } = await supabase
      .from("messages")
      .insert({ advisement_id: convo.id, sender_id: profile.id, body: text.trim(), attachment_path, attachment_name })
      .select()
      .single();
    setBusy(false);
    if (error) return setError(error.message);
    setMsgs((prev) => (prev?.some((x) => x.id === data.id) ? prev : [...(prev ?? []), data as Message]));
    setText("");
    setFile(null);
  }

  async function open(path: string) {
    const { data } = await supabase.storage.from("attachments").createSignedUrl(path, 300);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank");
  }

  const grouped = useMemo(() => {
    const out: { day: string; items: Message[] }[] = [];
    (msgs ?? []).forEach((m) => {
      const day = new Date(m.created_at).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric" });
      if (out.at(-1)?.day !== day) out.push({ day, items: [] });
      out.at(-1)!.items.push(m);
    });
    return out;
  }, [msgs]);

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-gray-200 bg-paper px-4 py-2.5">
        <button className="md:hidden" onClick={onBack} aria-label="Back"><ArrowLeft size={18} /></button>
        <Avatar name={otherName} size={30} tone={profile.role === "student" ? "bg-primary-100" : "bg-sky"} />
        <div>
          <p className="text-sm font-bold">{otherName}</p>
          <p className="text-[11px] text-mute">{profile.role === "student" ? "Research adviser" : "Advisee"}{!convo.is_active && " · inactive"}</p>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {!msgs ? (
          <Spinner />
        ) : msgs.length === 0 ? (
          <p className="pt-10 text-center text-sm text-mute">Say hello and share your research idea 👋</p>
        ) : (
          grouped.map((g) => (
            <div key={g.day} className="space-y-2">
              <p className="text-center"><span className="rounded-full bg-paper px-2 py-0.5 text-[11px] font-bold text-mute">{g.day}</span></p>
              {g.items.map((m) => {
                const mine = m.sender_id === profile.id;
                return (
                  <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[78%] rounded-2xl border border-gray-200 px-3.5 py-2 ${mine ? "rounded-br-sm bg-primary text-white" : "rounded-bl-sm bg-card"}`}>
                      {m.body && <p className="whitespace-pre-wrap break-words text-[14px] leading-snug">{m.body}</p>}
                      {m.attachment_path && (
                        <button onClick={() => open(m.attachment_path!)} className={`mt-1.5 flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-bold ${mine ? "border-white/40 hover:bg-white/10" : "border-gray-200 hover:bg-paper"}`}>
                          <FileText size={13} /> {m.attachment_name}
                        </button>
                      )}
                      <p className={`mt-0.5 text-right text-[10px] ${mine ? "text-white/60" : "text-mute"}`}>
                        {new Date(m.created_at).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })}
                        {mine && m.read_at && " · Seen"}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
        <div ref={bottom} />
      </div>
      {convo.is_active ? (
        <form onSubmit={send} className="border-t border-gray-200 bg-card p-3">
          {error && <div className="mb-2"><ErrorNote>{error}</ErrorNote></div>}
          {file && (
            <div className="mb-2 flex items-center gap-2 rounded-lg bg-paper px-2 py-1 text-xs font-semibold">
              <Paperclip size={13} /> {file.name}
              <button type="button" onClick={() => setFile(null)} className="ml-auto" aria-label="Remove file"><X size={13} /></button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <input ref={fileInput} type="file" className="hidden" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button type="button" className="btn btn-ghost px-2.5" onClick={() => fileInput.current?.click()} aria-label="Attach file"><Paperclip size={16} /></button>
            <textarea
              rows={1}
              className="input max-h-32 min-h-[40px] resize-none"
              placeholder="Write a message…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(e);
                }
              }}
            />
            <button className="btn btn-primary px-3" disabled={busy || (!text.trim() && !file)} aria-label="Send"><Send size={16} /></button>
          </div>
        </form>
      ) : (
        <p className="border-t border-gray-200 bg-paper p-3 text-center text-xs text-mute">This adviser assignment has ended. Messages are kept for reference.</p>
      )}
    </div>
  );
}
