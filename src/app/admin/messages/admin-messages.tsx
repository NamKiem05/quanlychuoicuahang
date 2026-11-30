"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAdminChatNotifications } from "../admin-chat-notifications";
import Link from "next/link";
import { ChatAttachment, ChatFileUpload } from "@/components/chat/chat-attachment";
import { chatDayLabel, chatLayout } from "@/components/chat/chat-format";

type ChatStore = { id: string; name: string; slug: string };
type ChatMessage = {
  id: string;
  store_id: string;
  sender_id: string | null;
  sender_role: "merchant" | "admin";
  body: string;
  created_at: string;
  attachment_path?: string | null;
  attachment_name?: string | null;
};

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const merged = new Map(current.map((message) => [message.id, message]));
  incoming.forEach((message) => merged.set(message.id, message));
  return [...merged.values()]
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    ;
}

function formatTime(value: string, includeDate = false) {
  return new Date(value).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    ...(includeDate ? { day: "2-digit" as const, month: "2-digit" as const } : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Stable avatar colour per store name, so each conversation is easy to spot. */
const avatarTones = ["blue", "green", "amber", "rose", "violet", "teal"] as const;
function avatarTone(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return avatarTones[hash % avatarTones.length];
}
function initial(name: string) {
  return name.trim().charAt(0).toLocaleUpperCase("vi-VN") || "C";
}

export default function AdminMessages({ stores, initialStoreId, admins }: { stores: ChatStore[]; initialStoreId?: string; admins: { id: string; name: string }[] }) {
  const supabase = useMemo(() => createClient(), []);
  const { unreadByStore, markStoreRead, setActiveStore } = useAdminChatNotifications();
  const [selectedStoreId, setSelectedStoreId] = useState(initialStoreId && stores.some((store) => store.id === initialStoreId) ? initialStoreId : stores[0]?.id ?? "");
  const [latestByStore, setLatestByStore] = useState<Record<string, ChatMessage>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isMobileThreadOpen, setIsMobileThreadOpen] = useState(false);
  const [connection, setConnection] = useState("connecting");
  const [errorMessage, setErrorMessage] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [assignmentError, setAssignmentError] = useState("");
  const [presence, setPresence] = useState<"online" | "offline" | "unknown">("unknown");
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const selectedRef = useRef(selectedStoreId);
  const olderLoadRef = useRef(false);
  useEffect(() => { selectedRef.current = selectedStoreId; }, [selectedStoreId]);

  const activeStore = stores.find((store) => store.id === selectedStoreId) ?? null;
  const visibleMessages = messages.filter((message) => message.store_id === selectedStoreId);

  useEffect(() => {
    // Keep the selected conversation in sync when server-provided stores change.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (!stores.some((store) => store.id === selectedStoreId)) {
      setSelectedStoreId(stores[0]?.id ?? "");
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [initialStoreId, selectedStoreId, stores]);

  useEffect(() => {
    const updateActiveConversation = () => {
      const threadIsVisible = window.matchMedia("(min-width: 761px)").matches || isMobileThreadOpen;
      const activeStoreId = threadIsVisible ? selectedStoreId : null;
      setActiveStore(activeStoreId);
      if (activeStoreId) markStoreRead(activeStoreId);
    };
    updateActiveConversation();
    window.addEventListener("resize", updateActiveConversation);
    return () => {
      window.removeEventListener("resize", updateActiveConversation);
      setActiveStore(null);
    };
  }, [isMobileThreadOpen, markStoreRead, selectedStoreId, setActiveStore]);

  useEffect(() => {
    if (!stores.length) return;
    let disposed = false;
    void supabase
      .from("store_admin_messages")
      .select("*")
      .in("store_id", stores.map((store) => store.id))
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(Math.max(100, stores.length * 10))
      .then(({ data, error }) => {
        if (disposed) return;
        if (error) {
          setErrorMessage("Chưa tải được danh sách tin nhắn. Hãy kiểm tra migration 021 và quyền truy cập.");
          return;
        }
        const latest: Record<string, ChatMessage> = {};
        for (const message of (data ?? []) as ChatMessage[]) {
          if (!latest[message.store_id]) latest[message.store_id] = message;
        }
        setLatestByStore(latest);
      });
    return () => { disposed = true; };
  }, [stores, supabase]);

  useEffect(() => {
    if (!stores.length) {
      // The subscription has no channel when there are no stores.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setConnection("idle");
      return;
    }
    const channel = supabase
      .channel("admin-store-conversations")
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "store_admin_messages",
      }, (payload) => {
        const message = payload.new as ChatMessage;
        setLatestByStore((current) => ({ ...current, [message.store_id]: message }));
        setMessages((current) => message.store_id === selectedStoreId ? mergeMessages(current, [message]) : current);
      })
      .subscribe((status) => {
        setConnection(status === "SUBSCRIBED" ? "connected" : status === "CHANNEL_ERROR" || status === "TIMED_OUT" ? "error" : "connecting");
      });
    return () => { void supabase.removeChannel(channel); };
  }, [selectedStoreId, stores, supabase]);

  useEffect(() => {
    // Reset the visible thread before the asynchronous fetch for another store.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (!selectedStoreId) {
      setMessages([]);
      setIsLoading(false);
      return;
    }
    let disposed = false;
    setMessages([]);
    setIsLoading(true);
    setHasOlder(false);
    setErrorMessage("");
    /* eslint-enable react-hooks/set-state-in-effect */
    void supabase
      .from("store_admin_messages")
      .select("*")
      .eq("store_id", selectedStoreId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(100)
      .then(({ data, error }) => {
        if (disposed) return;
        if (error) setErrorMessage("Chưa tải được cuộc trò chuyện. Hãy kiểm tra migration 021 và quyền truy cập.");
        setHasOlder((data?.length ?? 0) === 100);
        setMessages((current) => mergeMessages(current, ((data ?? []) as ChatMessage[]).reverse()));
        setIsLoading(false);
      });
    return () => { disposed = true; };
  }, [selectedStoreId, supabase]);

  useEffect(() => {
    if (!selectedStoreId) return;
    let disposed = false;
    void supabase.from("store_chat_assignments").select("assigned_to").eq("store_id", selectedStoreId).maybeSingle().then(({ data, error }) => {
      if (disposed) return;
      setAssignedTo(data?.assigned_to ?? "");
      setAssignmentError(error ? "Chưa tải được phân công. Cần cập nhật cơ sở dữ liệu." : "");
    });
    return () => { disposed = true; };
  }, [selectedStoreId, supabase]);

  async function assign(value: string) {
    const storeId = selectedStoreId;
    setAssignmentError("");
    const { error } = await supabase.rpc("assign_store_chat", { target_store: storeId, assignee: value || null });
    if (selectedRef.current !== storeId) return;
    if (error) setAssignmentError("Chưa cập nhật được phân công. Hãy kiểm tra quyền và migration.");
    else setAssignedTo(value);
  }

  useEffect(() => {
    if (!selectedStoreId) return;
    let disposed = false;
    const refresh = async () => {
      const result = await supabase.from("store_chat_presence").select("last_seen_at").eq("store_id", selectedStoreId).maybeSingle();
      if (disposed) return;
      if (result.error) setPresence("unknown");
      else setPresence(result.data?.last_seen_at && Date.now() - Date.parse(result.data.last_seen_at) < 90000 ? "online" : "offline");
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 30000);
    return () => { disposed = true; window.clearInterval(interval); };
  }, [selectedStoreId, supabase]);

  async function loadOlder() {
    const first = visibleMessages[0];
    const storeId = selectedStoreId;
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    const { data, error } = await supabase.from("store_admin_messages").select("*").eq("store_id", storeId)
      .or(`created_at.lt.${first.created_at},and(created_at.eq.${first.created_at},id.lt.${first.id})`)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(100);
    if (selectedRef.current === storeId) {
      if (error) setErrorMessage("Chưa tải được tin nhắn cũ.");
      else { olderLoadRef.current = true; setHasOlder((data?.length ?? 0) === 100); setMessages((current) => mergeMessages(current, (data ?? []) as ChatMessage[])); }
    }
    setLoadingOlder(false);
  }

  useEffect(() => {
    if (olderLoadRef.current) { olderLoadRef.current = false; return; }
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, selectedStoreId]);

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!selectedStoreId || !body || isSending) return;
    setIsSending(true);
    setErrorMessage("");
    try {
      const { data, error } = await supabase.rpc("send_store_admin_message", {
        requested_store_id: selectedStoreId,
        requested_body: body,
      });
      if (error || !data) {
        setErrorMessage("Chưa gửi được tin nhắn. Hãy thử lại sau.");
        return;
      }
      const sent = data as ChatMessage;
      setMessages((current) => mergeMessages(current, [sent]));
      setLatestByStore((current) => ({ ...current, [sent.store_id]: sent }));
      setDraft("");
    } catch {
      setErrorMessage("Chưa gửi được tin nhắn. Hãy kiểm tra kết nối rồi thử lại.");
    } finally {
      setIsSending(false);
    }
  }

  function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  const visibleStores = stores
    .filter((store) => `${store.name} ${latestByStore[store.id]?.body ?? ""}`.toLocaleLowerCase("vi-VN").includes(search.trim().toLocaleLowerCase("vi-VN")))
    .sort((a, b) => (latestByStore[b.id]?.created_at ?? "").localeCompare(latestByStore[a.id]?.created_at ?? "") || a.name.localeCompare(b.name, "vi"));

  const connectionLabel = connection === "connected" ? "Đã kết nối" : connection === "error" ? "Mất kết nối" : connection === "idle" ? "Chưa có cửa hàng" : "Đang kết nối";
  const presenceLabel = presence === "online" ? "Đang mở trang quản lý" : presence === "offline" ? "Không hoạt động gần đây" : "Chưa rõ trạng thái";

  return (
    <main className="admin-messages-page">
      <section className={`msg-app${isMobileThreadOpen ? " is-thread-open" : ""}`} aria-label="Tin nhắn với cửa hàng">
        <aside className="msg-sidebar">
          <header className="msg-sidebar-head">
            <h1>Tin nhắn</h1>
            <span className={`msg-connection is-${connection}`} title={connectionLabel}><i />{connectionLabel}</span>
          </header>
          <label className="msg-search">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15.5 10a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0zM14 14l5 5" /></svg>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm cửa hàng" aria-label="Tìm cửa hàng" />
          </label>
          <div className="msg-conversations">
            {visibleStores.map((store) => {
              const latest = latestByStore[store.id];
              const selected = store.id === selectedStoreId;
              const unread = unreadByStore[store.id] ?? 0;
              const preview = latest
                ? `${latest.sender_role === "admin" ? "Bạn: " : ""}${latest.attachment_name ? (/\.(jpe?g|png|webp)$/i.test(latest.attachment_name) ? "🖼 Hình ảnh" : `📎 ${latest.attachment_name}`) : latest.body}`
                : "Chưa có tin nhắn";
              return <button className={`msg-conversation${selected ? " is-selected" : ""}${unread > 0 ? " is-unread" : ""}`} type="button" key={store.id} onClick={() => { if (store.id !== selectedStoreId) { setAssignedTo(""); setAssignmentError(""); setPresence("unknown"); } setSelectedStoreId(store.id); setIsMobileThreadOpen(true); }} aria-pressed={selected}>
                <span className={`msg-avatar is-${avatarTone(store.name)}`} aria-hidden="true">{initial(store.name)}</span>
                <span className="msg-conversation-copy">
                  <span className="msg-conversation-top"><b>{store.name}</b>{latest && <time dateTime={latest.created_at}>{formatTime(latest.created_at, true)}</time>}</span>
                  <span className="msg-conversation-bottom"><small>{preview}</small>{unread > 0 && <span className="msg-unread">{unread > 99 ? "99+" : unread}</span>}</span>
                </span>
              </button>;
            })}
            {visibleStores.length === 0 && <p className="msg-list-empty">Không tìm thấy cửa hàng phù hợp.</p>}
          </div>
        </aside>

        <section className="msg-thread" aria-label={activeStore ? `Cuộc trò chuyện với ${activeStore.name}` : "Chọn cửa hàng"}>
          {activeStore ? <>
            <header className="msg-thread-head">
              <button className="msg-back" type="button" onClick={() => setIsMobileThreadOpen(false)} aria-label="Quay lại danh sách">
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6" /></svg>
              </button>
              <span className={`msg-avatar is-${avatarTone(activeStore.name)}`} aria-hidden="true">{initial(activeStore.name)}<i className={`msg-presence is-${presence}`} /></span>
              <div className="msg-thread-title">
                <h2>{activeStore.name}</h2>
                <p>{presenceLabel} · <Link href={`/admin/stores/${activeStore.id}`}>Hồ sơ cửa hàng</Link></p>
              </div>
              <label className="msg-assign">
                <span>Phụ trách</span>
                <select value={assignedTo} onChange={(event) => void assign(event.target.value)} disabled={!admins.length} aria-label="Nhân viên hỗ trợ phụ trách">
                  <option value="">Chưa phân công</option>
                  {assignedTo && !admins.some((admin) => admin.id === assignedTo) && <option value={assignedTo}>Tài khoản không còn quyền admin</option>}
                  {admins.map((admin) => <option key={admin.id} value={admin.id}>{admin.name}</option>)}
                </select>
              </label>
            </header>
            {assignmentError && <p className="msg-banner" role="alert">{assignmentError}</p>}

            <div className="msg-history" aria-live="polite" aria-relevant="additions text">
              {hasOlder && visibleMessages.length > 0 && <button className="msg-load-older" type="button" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? "Đang tải…" : "Xem tin nhắn trước"}</button>}
              {isLoading && <p className="msg-loading">Đang tải tin nhắn…</p>}
              {!isLoading && visibleMessages.length === 0 && <div className="msg-empty">
                <span className={`msg-avatar is-large is-${avatarTone(activeStore.name)}`} aria-hidden="true">{initial(activeStore.name)}</span>
                <b>{activeStore.name}</b><p>Chưa có tin nhắn. Gửi lời chào để bắt đầu trao đổi.</p>
              </div>}
              {visibleMessages.map((message, index) => {
                const ownMessage = message.sender_role === "admin";
                const { newDay, grouped } = chatLayout(message, visibleMessages[index - 1]);
                return <div key={message.id} className="msg-item">
                  {newDay && <div className="msg-day"><span>{chatDayLabel(message.created_at)}</span></div>}
                  <div className={`msg-row${ownMessage ? " is-own" : ""}${grouped ? " is-grouped" : ""}`}>
                    {!ownMessage && <span className={`msg-avatar is-small is-${avatarTone(activeStore.name)}`} aria-hidden="true">{grouped ? "" : initial(activeStore.name)}</span>}
                    <article className="msg-bubble">
                      {!ownMessage && !grouped && <small className="msg-sender">{activeStore.name}</small>}
                      {message.attachment_path && message.attachment_name ? <ChatAttachment path={message.attachment_path} name={message.attachment_name} /> : <p>{message.body}</p>}
                      <time dateTime={message.created_at}>{formatTime(message.created_at)}</time>
                    </article>
                  </div>
                </div>;
              })}
              <div ref={endRef} />
            </div>

            {errorMessage && <p className="msg-banner" role="alert">{errorMessage}</p>}
            <div className="msg-composer">
              <div className="msg-toolbar">
                <ChatFileUpload key={selectedStoreId} storeId={selectedStoreId} onSent={(sent) => { if (selectedRef.current === sent.store_id) setMessages((current) => mergeMessages(current, [sent])); setLatestByStore((current) => ({ ...current, [sent.store_id]: sent })); }} />
              </div>
              <form className="msg-compose" onSubmit={sendMessage}>
                <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={submitOnEnter} rows={1} maxLength={2000} placeholder={`Nhập tin nhắn tới ${activeStore.name}`} aria-label="Nội dung tin nhắn" disabled={isSending} />
                <button type="submit" disabled={!draft.trim() || isSending} aria-label={isSending ? "Đang gửi" : "Gửi tin nhắn"} title="Gửi (Enter)">
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-2.5-6.5L4 12z" /></svg>
                </button>
              </form>
            </div>
          </> : <div className="msg-empty msg-empty-page"><b>Chọn một cửa hàng</b><p>Chọn cuộc trò chuyện bên trái để bắt đầu nhắn tin.</p></div>}
        </section>
      </section>
    </main>
  );
}
