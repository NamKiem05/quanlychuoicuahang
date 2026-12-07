"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import notificationStyles from "./chat-notifications.module.css";
import { ChatAttachment, ChatFileUpload } from "./chat-attachment";
import { chatClock, chatDayLabel, chatLayout } from "./chat-format";
import { armChatSound, playChatSound } from "@/lib/chat-sound";
import "./store-admin-chat.css";

type ChatStore = { id: string; name: string };
const greetingSessionKey = "growdesk-help-greeting-shown";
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
const EMPTY_STORES: ChatStore[] = [];

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const messages = new Map(current.map((message) => [message.id, message]));
  incoming.forEach((message) => messages.set(message.id, message));
  return [...messages.values()]
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    ;
}

function messageTime(value: string) {
  return new Date(value).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function StoreAdminChat({
  mode,
  theme,
  storeId,
  storeName,
  stores = EMPTY_STORES,
}: {
  mode: "admin" | "merchant";
  theme?: "admin" | "merchant";
  storeId?: string | null;
  storeName?: string;
  stores?: ChatStore[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const storeOptions = mode === "admin"
    ? stores
    : storeId && storeName ? [{ id: storeId, name: storeName }] : [];
  const [selectedStoreId, setSelectedStoreId] = useState(mode === "admin" ? stores[0]?.id ?? "" : storeId ?? "");
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [connection, setConnection] = useState("connecting");
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [incomingNotice, setIncomingNotice] = useState<ChatMessage | null>(null);
  const visibleMessages = messages.filter((message) => message.store_id === selectedStoreId);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const messageListRef = useRef<HTMLDivElement | null>(null);
  const messageEndRef = useRef<HTMLDivElement | null>(null);
  const isOpenRef = useRef(isOpen);
  const ownRoleRef = useRef(mode);
  const selectedStoreRef = useRef(selectedStoreId);
  const olderLoadRef = useRef(false);
  useEffect(() => {
    isOpenRef.current = isOpen;
    ownRoleRef.current = mode;
    selectedStoreRef.current = selectedStoreId;
  }, [isOpen, mode, selectedStoreId]);

  useEffect(() => {
    // The portal target is only available after mounting in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPortalTarget(document.body);
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 760px)");
    const updateViewport = () => setIsMobileViewport(query.matches);
    updateViewport();
    query.addEventListener("change", updateViewport);
    return () => query.removeEventListener("change", updateViewport);
  }, []);

  // Unlock the message sound on the first click or key press anywhere on the page.
  useEffect(() => armChatSound(), []);

  // Store side: greet once per browser tab session, shortly after the dashboard opens, then hide after 10 s.
  const [showGreeting, setShowGreeting] = useState(false);
  useEffect(() => {
    if (mode !== "merchant") return;
    try {
      if (window.sessionStorage.getItem(greetingSessionKey)) return;
    } catch {
      return; // Storage blocked: skip the greeting rather than show it on every page.
    }
    // The flag is written when the greeting appears, so an effect cleaned up before then (Strict Mode) does not use it up.
    const showId = window.setTimeout(() => {
      try { window.sessionStorage.setItem(greetingSessionKey, "1"); } catch { return; }
      setShowGreeting(true);
    }, 1500);
    const hideId = window.setTimeout(() => setShowGreeting(false), 11500);
    return () => { window.clearTimeout(showId); window.clearTimeout(hideId); };
  }, [mode]);

  useEffect(() => {
    if (mode !== "merchant" || !storeId) return;
    const heartbeat = () => { if (!document.hidden) void supabase.rpc("heartbeat_store_chat", { target_store: storeId }); };
    heartbeat();
    const interval = window.setInterval(heartbeat, 30000);
    document.addEventListener("visibilitychange", heartbeat);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", heartbeat); };
  }, [mode, storeId, supabase]);

  useEffect(() => {
    // Reconcile the selected store with updated server-provided options.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (mode === "merchant") {
      setSelectedStoreId(storeId ?? "");
      return;
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    if (!stores.some((store) => store.id === selectedStoreId)) {
      setSelectedStoreId(stores[0]?.id ?? "");
    }
  }, [mode, selectedStoreId, storeId, stores]);

  useEffect(() => {
    // Clear the previous conversation while loading the selected one.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (!selectedStoreId || !isOpen) {
      if (!selectedStoreId) {
        setMessages([]);
        setConnection("idle");
      }
      setIsLoading(false);
      return;
    }

    let disposed = false;
    setMessages([]);
    setIsLoading(true);
    setHasOlder(false);
    setErrorMessage("");
    /* eslint-enable react-hooks/set-state-in-effect */
    void (async () => {
      const { data, error } = await supabase
        .from("store_admin_messages")
        .select("*")
        .eq("store_id", selectedStoreId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(100);
      if (disposed) return;
      if (error) setErrorMessage("Chưa tải được tin nhắn. Hãy kiểm tra migration 021 và quyền truy cập.");
      setHasOlder((data?.length ?? 0) === 100);
      setMessages((current) => mergeMessages(current, ((data ?? []) as ChatMessage[]).reverse()));
      setIsLoading(false);
    })();

    return () => {
      disposed = true;
    };
  }, [isOpen, selectedStoreId, supabase]);

  useEffect(() => {
    // Reflect the lifecycle of the realtime subscription in the UI.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (!selectedStoreId) {
      setConnection("idle");
      return;
    }
    let disposed = false;
    setConnection("connecting");
    /* eslint-enable react-hooks/set-state-in-effect */
    const channel = supabase
      .channel(`store-admin-chat:${selectedStoreId}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "store_admin_messages",
        filter: `store_id=eq.${selectedStoreId}`,
      }, (payload) => {
        if (disposed) return;
        const message = payload.new as ChatMessage;
        setMessages((current) => mergeMessages(current, [message]));
        if (message.sender_role === ownRoleRef.current) return;
        // Sound for a message the user is not looking at: chat closed, or the tab is in the background.
        if (!isOpenRef.current || document.hidden) playChatSound();
        if (isOpenRef.current) return;
        setUnreadCount((current) => current + 1);
        setIncomingNotice(message);
        if (document.hidden && "Notification" in window && window.Notification.permission === "granted") {
          const browserNotice = new window.Notification("Tin nhắn mới từ quản trị viên", {
            body: message.body,
            tag: message.id,
          });
          browserNotice.onclick = () => {
            window.focus();
            setIsOpen(true);
            setUnreadCount(0);
            setIncomingNotice(null);
            browserNotice.close();
          };
        }
      })
      .subscribe((status) => {
        if (disposed) return;
        setConnection(status === "SUBSCRIBED" ? "connected" : status === "CHANNEL_ERROR" || status === "TIMED_OUT" ? "error" : "connecting");
      });

    return () => {
      disposed = true;
      void supabase.removeChannel(channel);
    };
  }, [selectedStoreId, supabase]);

  useEffect(() => {
    if (!incomingNotice) return;
    const timeoutId = window.setTimeout(() => setIncomingNotice(null), 7000);
    return () => window.clearTimeout(timeoutId);
  }, [incomingNotice]);

  useEffect(() => {
    if (!isOpen) return;
    if (olderLoadRef.current) { olderLoadRef.current = false; return; }
    messageEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [isOpen, messages, selectedStoreId]);

  async function loadOlder() {
    const first = visibleMessages[0];
    const currentStore = selectedStoreId;
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    const result = await supabase.from("store_admin_messages").select("*").eq("store_id", currentStore)
      .or(`created_at.lt.${first.created_at},and(created_at.eq.${first.created_at},id.lt.${first.id})`)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(100);
    if (selectedStoreRef.current === currentStore) {
      if (result.error) setErrorMessage("Chưa tải được tin nhắn cũ.");
      else { olderLoadRef.current = true; setHasOlder((result.data?.length ?? 0) === 100); setMessages((current) => mergeMessages(current, (result.data ?? []) as ChatMessage[])); }
    }
    setLoadingOlder(false);
  }

  if (!storeOptions.length || !portalTarget) return null;

  const activeStore = storeOptions.find((store) => store.id === selectedStoreId) ?? storeOptions[0];
  const ownRole = mode;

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
      setMessages((current) => mergeMessages(current, [data as ChatMessage]));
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

  function toggleChat() {
    setIsOpen((current) => {
      const next = !current;
      if (next) {
        setUnreadCount(0);
        setIncomingNotice(null);
        setShowGreeting(false);
      }
      return next;
    });
  }

  const notificationToastStyle: CSSProperties = {
    position: "fixed",
    zIndex: 10001,
    right: isMobileViewport ? 12 : 22,
    bottom: isMobileViewport ? "calc(144px + env(safe-area-inset-bottom))" : 82,
    width: "min(390px, calc(100vw - 24px))",
    display: "grid",
    gridTemplateColumns: "36px minmax(0, 1fr) auto 26px",
    alignItems: "center",
    gap: 9,
    padding: 12,
    border: "1px solid #dce5ef",
    borderRadius: 13,
    background: "#fff",
    color: "#26364f",
    boxShadow: "0 14px 38px #15263d2b",
  };
  const notificationCopyStyle: CSSProperties = { minWidth: 0, display: "flex", flexDirection: "column", gap: 4 };
  const notificationBodyStyle: CSSProperties = { display: "block", overflow: "hidden", color: "#748197", fontSize: 10, lineHeight: 1.4, overflowWrap: "anywhere" };
  const launcherBadgeStyle: CSSProperties = {
    position: "absolute",
    top: -7,
    right: -7,
    width: 22,
    minWidth: 22,
    height: 22,
    display: "grid",
    placeItems: "center",
    padding: 0,
    border: "2px solid #fff",
    borderRadius: "50%",
    background: "#ed3348",
    color: "#fff",
    boxShadow: "0 2px 8px #182c1f55",
    fontSize: 10,
    fontWeight: 800,
    lineHeight: 1,
  };

  return createPortal((
    <div
      className={`store-admin-chat is-${theme ?? mode}`}
      style={{ position: "fixed", right: 22, bottom: 22, zIndex: 9999 }}
    >
      {incomingNotice && !isOpen && <div className={notificationStyles.toast} style={notificationToastStyle} role="status" aria-live="polite">
        <span className={notificationStyles.toastIcon} style={{ width: 36, height: 36, display: "grid", placeItems: "center", borderRadius: "50%", background: "#e8f5ec", color: "#087647", fontSize: 16 }} aria-hidden="true">✉</span>
        <span className={notificationStyles.toastCopy} style={notificationCopyStyle}>
          <b style={{ color: "#26364f", fontSize: 11, lineHeight: 1.35 }}>Tin nhắn mới từ quản trị viên</b>
          <small style={notificationBodyStyle}>{incomingNotice.body}</small>
        </span>
        <button className={notificationStyles.toastLink} style={{ minHeight: 30, padding: "0 10px", border: "1px solid #d5eadd", borderRadius: 8, background: "#eff8f1", color: "#087647", fontSize: 10, fontWeight: 700, cursor: "pointer" }} type="button" onClick={() => { setIsOpen(true); setUnreadCount(0); setIncomingNotice(null); }}>Xem</button>
        <button className={notificationStyles.toastClose} style={{ width: 26, height: 26, border: 0, borderRadius: "50%", background: "#f3f6f4", color: "#718078", fontSize: 18, cursor: "pointer" }} type="button" aria-label="Đóng thông báo tin nhắn" onClick={() => setIncomingNotice(null)}>×</button>
      </div>}
      {isOpen && <section className="store-admin-chat-panel chat-widget" role="dialog" aria-label={mode === "admin" ? "Tin nhắn với cửa hàng" : "Nhắn tin với quản trị viên"}>
        <header className="chat-widget-head">
          <span className="chat-widget-avatar" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M4 14v-3a8 8 0 0 1 16 0v3 M4 13h3v6H4z M17 13h3v6h-3z M20 19q0 2-4 2h-3" /></svg>
            <i className={`chat-widget-dot is-${connection}`} />
          </span>
          <div className="chat-widget-title">
            <b>{mode === "admin" ? (activeStore?.name ?? "Tin nhắn cửa hàng") : "Hỗ trợ từ quản trị viên"}</b>
            <small>{connection === "connected" ? "Đang kết nối · tin nhắn được gửi ngay" : connection === "error" ? "Mất kết nối, đang thử lại…" : "Đang kết nối…"}</small>
          </div>
          <button className="chat-widget-close" type="button" onClick={() => setIsOpen(false)} aria-label="Thu nhỏ khung chat">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
        </header>

        {mode === "admin" && <label className="chat-widget-store">Cửa hàng
          <select value={selectedStoreId} onChange={(event) => setSelectedStoreId(event.target.value)} aria-label="Chọn cửa hàng cần nhắn tin">
            {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
          </select>
        </label>}

        <div className="chat-widget-thread" ref={messageListRef} aria-live="polite" aria-relevant="additions text">
          {hasOlder && visibleMessages.length > 0 && <button className="chat-widget-older" type="button" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? "Đang tải…" : "Xem tin nhắn trước"}</button>}
          {isLoading && <p className="chat-widget-state">Đang tải tin nhắn…</p>}
          {!isLoading && visibleMessages.length === 0 && <div className="chat-widget-empty">
            <span aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4.5 5.75h15a1.75 1.75 0 0 1 1.75 1.75v9a1.75 1.75 0 0 1-1.75 1.75h-8.7l-4.8 2.7v-2.7H4.5a1.75 1.75 0 0 1-1.75-1.75v-9A1.75 1.75 0 0 1 4.5 5.75Z" /></svg></span>
            <b>{mode === "admin" ? `Bắt đầu trao đổi với ${activeStore.name}` : "Bạn cần hỗ trợ?"}</b>
            <p>{mode === "admin" ? "Tin nhắn sẽ hiện ngay ở trang quản lý của cửa hàng." : "Nhắn cho quản trị viên về đơn hàng, thanh toán hay cách dùng trang quản lý."}</p>
          </div>}
          {visibleMessages.map((message, index) => {
            const ownMessage = message.sender_role === ownRole;
            const { newDay, grouped } = chatLayout(message, visibleMessages[index - 1]);
            return <div className="chat-widget-item" key={message.id}>
              {newDay && <div className="chat-widget-day"><span>{chatDayLabel(message.created_at)}</span></div>}
              <article className={`chat-widget-message${ownMessage ? " is-own" : ""}${grouped ? " is-grouped" : ""}`}>
                {!ownMessage && !grouped && <small>{message.sender_role === "admin" ? "Quản trị viên" : activeStore.name}</small>}
                <div className="chat-widget-bubble">
                  {message.attachment_path && message.attachment_name ? <ChatAttachment path={message.attachment_path} name={message.attachment_name} /> : <p>{message.body}</p>}
                  <time dateTime={message.created_at} title={messageTime(message.created_at)}>{chatClock(message.created_at)}</time>
                </div>
              </article>
            </div>;
          })}
          <div ref={messageEndRef} />
        </div>

        {errorMessage && <p className="chat-widget-error" role="alert">{errorMessage}</p>}
        <div className="chat-widget-composer">
          <form className="chat-widget-compose" onSubmit={sendMessage}>
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={submitOnEnter}
              maxLength={2000}
              rows={1}
              placeholder="Nhập tin nhắn…"
              aria-label="Nội dung tin nhắn (Enter để gửi, Shift + Enter để xuống dòng)"
              disabled={!selectedStoreId || isSending}
            />
            <button type="submit" disabled={!draft.trim() || isSending || !selectedStoreId} aria-label={isSending ? "Đang gửi" : "Gửi tin nhắn"} title="Gửi (Enter)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l16-8-6 16-2.5-6.5L4 12z" /></svg>
            </button>
          </form>
          <div className="chat-widget-toolbar">
            <ChatFileUpload key={selectedStoreId} storeId={selectedStoreId} onSent={(sent) => { if (selectedStoreRef.current === sent.store_id) setMessages((current) => mergeMessages(current, [sent])); }} />
            <span>Enter để gửi · Shift + Enter xuống dòng</span>
          </div>
        </div>
      </section>}

      {showGreeting && !isOpen && !incomingNotice && <div className="help-greeting" role="status">
        <button type="button" className="help-greeting-text" onClick={toggleChat}>Bạn đang gặp vấn đề gì?</button>
        <button type="button" className="help-greeting-close" aria-label="Ẩn lời chào" onClick={() => setShowGreeting(false)}>×</button>
      </div>}
      <button className={`store-admin-chat-launcher ${mode === "merchant" ? "is-photo " : ""}${notificationStyles.launcher}`} style={{ position: "relative" }} type="button" onClick={toggleChat} aria-expanded={isOpen} aria-label={isOpen ? "Đóng chat hỗ trợ" : unreadCount ? `${unreadCount} tin nhắn mới, mở chat hỗ trợ` : "Mở chat hỗ trợ"}>
        {mode === "merchant" ? <>
          {/* eslint-disable-next-line @next/next/no-img-element -- 14 KB static photo, already sized for the button. */}
          <img src="/support/admin-chat.webp" alt="" width={192} height={192} />
        </> : <>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5.75h15a1.75 1.75 0 0 1 1.75 1.75v9a1.75 1.75 0 0 1-1.75 1.75h-8.7l-4.8 2.7v-2.7H4.5a1.75 1.75 0 0 1-1.75-1.75v-9A1.75 1.75 0 0 1 4.5 5.75Z"/><path d="M7 10h10M7 13.5h7"/></svg>
          <span>{isOpen ? "Đóng" : "Tin nhắn"}</span>
        </>}
        {!isOpen && unreadCount > 0 && <span className={notificationStyles.badge} style={launcherBadgeStyle}>{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>
    </div>
  ), portalTarget);
}
