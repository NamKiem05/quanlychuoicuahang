"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { noticeKindForStatus, wantsOrderNotice, type NoticeKind } from "@/lib/order-notices";
import { platformNoticeCategories } from "@/lib/platform-notice-categories";
import OrderPushToggle from "./order-push-toggle";

type OrderNotice = {
  id: string;
  code: string;
  customer: string;
  total: number;
  createdAt: string;
  read: boolean;
  kind: NoticeKind;
  /** Table name for a dine-in round (QR ordering); such notices open the table board. */
  table?: string | null;
  fulfillment?: string | null;
  /** Where the notice leads, when not decided by its kind (see noticeHref). */
  href?: string;
};

type RealtimeOrder = {
  id?: string;
  public_code?: string | null;
  customer_name?: string | null;
  total_vnd?: number | string | null;
  created_at?: string | null;
  cancellation_request_status?: string | null;
  cancellation_requested_at?: string | null;
  customer_cancelled_at?: string | null;
  fulfillment?: string | null;
  table_name_snapshot?: string | null;
  status?: string | null;
  payment_method?: string | null;
  payment_status?: string | null;
  payment_confirmation_source?: string | null;
  held_for_payment?: boolean | null;
};
/** A platform notice sent to this store (platform_notifications), read or not by this member. */
type PlatformNotice = { id: string; title: string; body: string; category: string; createdAt: string; read: boolean };
type NoticeTab = "orders" | "platform";
/** How many platform notices the bell's "Nền tảng" tab lists; the notices page has the rest. */
const PLATFORM_LIST_SIZE = 8;

/** A row of store_order_events (status changes, published by migration 202612060005). */
type OrderEvent = { order_id?: string; event_type?: string; new_value?: string | null; actor_id?: string | null; created_at?: string | null };

/** Where a notice leads: kitchen work to the kitchen screen, dine-in rounds to the table board, the rest to the online board. */
const noticeHref = (notice: OrderNotice) => notice.href ?? (notice.kind === "to_cook" ? "/dashboard/kitchen" : notice.table ? "/dashboard/table-orders" : "/dashboard/online-orders");
/** Icon of the toast per kind (its colour comes from data-kind in globals.css). */
const toastIcons: Record<NoticeKind, Parameters<typeof SidebarIcon>[0]["name"]> = {
  new_order: "bag", cancellation_request: "info", to_cook: "kitchen", ready: "box", customer_cancelled: "close", assigned: "delivery", declined: "delivery",
};
/** Second line: the guest's name, or "Gọi tại bàn" when the round carries only the table name. */
const noticeMeta = (notice: OrderNotice) =>
  notice.table ? (notice.customer && notice.customer !== notice.table ? `Gọi tại bàn · ${notice.customer}` : "Gọi tại bàn") : notice.customer;
const noticeTitle = (notice: OrderNotice) => {
  if (notice.kind === "cancellation_request") return "Khách yêu cầu hủy";
  if (notice.kind === "customer_cancelled") return "Khách đã hủy đơn";
  if (notice.kind === "to_cook") return notice.table ? `${notice.table} · cần làm` : "Đơn cần làm";
  if (notice.kind === "assigned") return "Bạn được giao đơn này";
  if (notice.kind === "declined") return "Người giao đã từ chối, chọn người khác";
  if (notice.kind === "ready") return notice.table ? `${notice.table} · món đã xong` : notice.fulfillment === "delivery" ? "Đơn giao đã sẵn sàng" : "Món đã xong, chờ khách lấy";
  return notice.table ? `${notice.table} gọi món` : "Đơn mới";
};

/**
 * Notification bell of the dashboard header, with two tabs:
 * - "Đơn hàng": live order notices. What it announces follows the member's role (src/lib/order-notices.ts):
 *   new orders and cancellation requests for the counter, orders to cook for the kitchen, finished dishes
 *   for whoever hands them over or delivers them. Steps the member took themselves are not announced.
 * - "Nền tảng": the latest notices from GrowDesk (platform_notifications), unread per member.
 * The badge counts both.
 */
export default function OrderNotificationBell({ storeId, storeName, permissions, userId }: { storeId: string | null; storeName: string; permissions: readonly string[]; userId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [notices, setNotices] = useState<OrderNotice[]>([]);
  const [open, setOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [connection, setConnection] = useState("connecting");
  const [toast, setToast] = useState<OrderNotice | null>(null);
  const [tab, setTab] = useState<NoticeTab>("orders");
  const [platformUnread, setPlatformUnread] = useState<number | null>(null);
  const [platformNotices, setPlatformNotices] = useState<PlatformNotice[] | null>(null);
  const [platformFailed, setPlatformFailed] = useState(false);
  const noticesRef = useRef<OrderNotice[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Its own sound for an order the guest cancelled (donhuy.mp3), unlocked together with the order sound.
  const cancelAudioRef = useRef<HTMLAudioElement | null>(null);
  const soundEnabledRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const wants = useEffectEvent((kind: NoticeKind, fulfillment: string | null | undefined) => wantsOrderNotice(permissions, kind, fulfillment));
  const refreshOrderViews = useEffectEvent(() => {
    // Order boards follow changes live: a new, cancelled or moved order shows up without reloading.
    // The online board and the kitchen refresh themselves (TableOrdersLive): refreshing here too would
    // render them twice for every change.
    if (["/dashboard", "/dashboard/orders"].includes(pathname)) router.refresh();
  });
  const unreadCount = notices.filter((notice) => !notice.read).length;
  const badgeCount = unreadCount + (platformUnread ?? 0);

  /** Turns the order sound on. preview plays it once (a deliberate click); otherwise it only unlocks audio silently. */
  const enableSound = async (preview: boolean) => {
    try {
      const audio = audioRef.current ?? new Audio(ORDER_SOUND_URL);
      audioRef.current = audio;
      const cancelAudio = cancelAudioRef.current ?? new Audio(CANCELLED_SOUND_URL);
      cancelAudioRef.current = cancelAudio;
      await (preview ? restartSound(audio) : unlockSound(audio));
      // Safari plays an element later only if it was started inside the same click: unlock it silently too.
      await unlockSound(cancelAudio).catch(() => undefined);
      soundEnabledRef.current = true;
      setSoundEnabled(true);
      saveSoundPreference("on");
    } catch {
      // The browser refused playback; the reminder stays visible so the merchant can try again.
    }
  };
  const disableSound = () => {
    soundEnabledRef.current = false;
    setSoundEnabled(false);
    saveSoundPreference("off");
  };
  const armSound = useEffectEvent(() => {
    if (!soundEnabledRef.current) void enableSound(false);
  });

  // Browsers block audio until the page gets a click or key press. A merchant who turned the
  // sound on before gets it back on their first interaction with any page, without the button.
  useEffect(() => {
    if (!storeId || readSoundPreference() !== "on") return;
    const arm = () => armSound();
    const options = { capture: true, once: true } as const;
    document.addEventListener("pointerdown", arm, options);
    document.addEventListener("keydown", arm, options);
    return () => {
      document.removeEventListener("pointerdown", arm, options);
      document.removeEventListener("keydown", arm, options);
    };
  }, [storeId]);

  // Unread platform notices: checked on load, every 30 s and when the tab becomes visible again.
  const fetchPlatformUnread = async () => {
    if (!storeId || document.hidden) return;
    const result = await createClient().rpc("count_unread_platform_notifications", { requested_store: storeId });
    setPlatformUnread(result.error ? null : Number(result.data));
  };
  const refreshPlatformUnread = useEffectEvent(() => void fetchPlatformUnread());
  useEffect(() => {
    if (!storeId) return;
    const refresh = () => refreshPlatformUnread();
    refresh();
    const interval = window.setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", refresh); };
  }, [storeId]);

  /** The latest platform notices of the store, marked read for this member (RLS limits both reads to the store). */
  const fetchPlatformNotices = async () => {
    if (!storeId) return;
    const supabase = createClient();
    const [list, reads] = await Promise.all([
      supabase.from("platform_notifications").select("id, title, body, category, created_at, platform_notification_recipients!inner(store_id)")
        .eq("platform_notification_recipients.store_id", storeId).order("created_at", { ascending: false }).order("id").limit(PLATFORM_LIST_SIZE),
      supabase.from("platform_notification_reads").select("notification_id").eq("store_id", storeId).eq("user_id", userId),
    ]);
    if (list.error || reads.error) {
      setPlatformFailed(true);
      return;
    }
    const read = new Set((reads.data ?? []).map((row) => row.notification_id as string));
    setPlatformFailed(false);
    setPlatformNotices((list.data ?? []).map((row) => ({ id: row.id, title: row.title, body: row.body, category: row.category, createdAt: row.created_at, read: read.has(row.id) })));
  };
  /** Shows the "Nền tảng" tab; its list is fetched each time it is shown, so it is never stale. */
  const showPlatformTab = () => {
    setTab("platform");
    void fetchPlatformNotices();
  };

  // New orders show in the tab title, e.g. "(2) Đơn hàng | …", so a merchant on another tab notices them.
  // Next.js rewrites the title on navigation, so a MutationObserver re-applies the count.
  useEffect(() => {
    if (!storeId) return;
    const apply = () => {
      const base = document.title.replace(TITLE_COUNT_PREFIX, "");
      const next = unreadCount ? `(${unreadCount > 99 ? "99+" : unreadCount}) ${base}` : base;
      if (document.title !== next) document.title = next;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = document.title.replace(TITLE_COUNT_PREFIX, "");
    };
  }, [storeId, unreadCount]);

  useEffect(() => {
    if (!storeId) return;
    // Audio playback requires a user gesture in each browser session.
    soundEnabledRef.current = false;

    const supabase = createClient();
    let orderRefreshTimer: number | undefined;
    const queueOrderRefresh = () => {
      if (orderRefreshTimer !== undefined) window.clearTimeout(orderRefreshTimer);
      orderRefreshTimer = window.setTimeout(() => {
        orderRefreshTimer = undefined;
        refreshOrderViews();
      }, 150);
    };
    // A dine-in round is inserted as a pickup order and turned into a dine-in one by an UPDATE in the
    // same transaction (create_dine_in_order). New orders therefore wait briefly for that UPDATE, and
    // a later UPDATE still upgrades a notice already shown.
    const pendingRows = new Map<string, { row: RealtimeOrder; timer: number }>();
    const toNotice = (row: RealtimeOrder & { id: string }): OrderNotice => ({
      id: row.id,
      code: row.public_code || "Đơn mới",
      customer: row.customer_name || "Khách hàng",
      total: Number(row.total_vnd ?? 0),
      createdAt: row.created_at || new Date().toISOString(),
      read: false,
      kind: "new_order",
      table: row.fulfillment === "dine_in" ? row.table_name_snapshot || "Bàn" : null,
      fulfillment: row.fulfillment,
    });
    const publishNotice = (notice: OrderNotice) => {
      const next = [notice, ...noticesRef.current.filter((item) => item.id !== notice.id)].slice(0, 30);
      noticesRef.current = next;
      setNotices(next);
      setToast(notice);
      if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), 7000);

      const sound = notice.kind === "customer_cancelled" ? cancelAudioRef.current ?? audioRef.current : audioRef.current;
      if (soundEnabledRef.current && sound) playSound(sound);
      if (document.hidden && "Notification" in window && window.Notification.permission === "granted") {
        const browserNotice = new window.Notification(
          `${noticeTitle(notice)} · ${notice.code}`,
          {
            body: `${notice.table ? "Gọi tại bàn" : notice.customer} · ${notice.total.toLocaleString("vi-VN")}₫ · ${storeName}`,
            tag: notice.id,
          },
        );
        browserNotice.onclick = () => {
          window.focus();
          router.push(noticeHref(notice));
          browserNotice.close();
        };
      }
    };
    const channel = supabase
      .channel(`store-orders:${storeId}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "orders",
        filter: `store_id=eq.${storeId}`,
      }, (payload) => {
        const row = payload.new as RealtimeOrder;
        const id = row.id;
        if (!id) return;
        queueOrderRefresh();
        const timer = window.setTimeout(() => {
          const latest = pendingRows.get(id)?.row ?? row;
          pendingRows.delete(id);
          // The insert event carries the order as first saved. An online transfer order is then held
          // until it is paid (held_for_payment) and this store can no longer read it: no notice yet.
          void supabase.from("orders").select("id").eq("id", id).maybeSingle().then(({ data, error }) => {
            if (!error && !data) return;
            if (wants("new_order", latest.fulfillment)) publishNotice(toNotice({ ...latest, id }));
            // An order created already confirmed goes straight to the kitchen.
            else if (latest.status === "confirmed" && wants("to_cook", latest.fulfillment)) publishNotice({ ...toNotice({ ...latest, id }), id: `${id}:to_cook`, kind: "to_cook" });
          });
        }, 800);
        pendingRows.set(id, { row, timer });
      })
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "orders",
        filter: `store_id=eq.${storeId}`,
      }, (payload) => {
        queueOrderRefresh();
        const row = payload.new as RealtimeOrder;
        const rowId = row.id;
        // The dine-in UPDATE of a just-inserted round: keep the newest row for the waiting notice.
        const pending = rowId ? pendingRows.get(rowId) : undefined;
        if (pending) pending.row = { ...pending.row, ...row };
        else if (rowId && row.fulfillment === "dine_in" && noticesRef.current.some((item) => item.id === rowId && !item.table)) {
          const upgrade = (item: OrderNotice) => item.id === rowId ? { ...item, table: row.table_name_snapshot || "Bàn", customer: row.customer_name || item.customer } : item;
          noticesRef.current = noticesRef.current.map(upgrade);
          setNotices(noticesRef.current);
          setToast((current) => current ? upgrade(current) : current);
        }
        // An online transfer order reaches the store only once SePay sees the money (held_for_payment):
        // the store cannot read it before, so the payment UPDATE is its "new order".
        if (row.id && row.status === "pending" && row.held_for_payment === false && row.payment_method === "bank_transfer"
          && row.payment_status === "paid" && row.payment_confirmation_source === "sepay"
          && wants("new_order", row.fulfillment) && !noticesRef.current.some((item) => item.id === row.id)) {
          publishNotice(toNotice({ ...row, id: row.id }));
          return;
        }
        if (row.id && row.status === "cancelled" && row.customer_cancelled_at && wants("customer_cancelled", row.fulfillment)) {
          const id = `${row.id}:customer_cancelled`;
          if (!noticesRef.current.some((item) => item.id === id)) {
            publishNotice({ ...toNotice({ ...row, id: row.id }), id, kind: "customer_cancelled", createdAt: row.customer_cancelled_at, href: "/dashboard/orders" });
          }
          return;
        }
        if (!row.id || row.cancellation_request_status !== "pending" || !row.cancellation_requested_at || !wants("cancellation_request", row.fulfillment)) return;
        const notice: OrderNotice = {
          id: `${row.id}:cancellation:${row.cancellation_requested_at}`,
          code: row.public_code || "Đơn hàng",
          customer: row.customer_name || "Khách hàng",
          total: Number(row.total_vnd ?? 0),
          createdAt: row.cancellation_requested_at,
          read: false,
          kind: "cancellation_request",
        };
        if (noticesRef.current.some((item) => item.id === notice.id)) return;
        publishNotice(notice);
      })
      // Status changes (store_order_events): an order to cook, dishes ready to hand over or deliver.
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "store_order_events",
        filter: `store_id=eq.${storeId}`,
      }, (payload) => {
        const event = payload.new as OrderEvent;
        // A change of carrier (202612260003) is a notice only for the member now chosen.
        const kind: NoticeKind | null = event.event_type === "status" ? noticeKindForStatus(event.new_value) : event.event_type === "delivery" ? "assigned" : event.event_type === "delivery_declined" ? "declined" : null;
        const orderId = event.order_id;
        if (!kind || !orderId || event.actor_id === userId) return;
        const id = `${orderId}:${kind}`;
        if (noticesRef.current.some((item) => item.id === id)) return;
        void supabase.from("orders").select("id, public_code, customer_name, total_vnd, created_at, fulfillment, table_name_snapshot, delivery_assignee_id")
          .eq("id", orderId).maybeSingle().then(({ data }) => {
            const order = data as (RealtimeOrder & { id: string; delivery_assignee_id: string | null }) | null;
            if (!order || !wants(kind, order.fulfillment) || noticesRef.current.some((item) => item.id === id)) return;
            if (kind === "assigned" && order.delivery_assignee_id !== userId) return;
            publishNotice({ ...toNotice(order), id, kind, createdAt: event.created_at || new Date().toISOString() });
          });
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") queueOrderRefresh();
        setConnection(status === "SUBSCRIBED" ? "connected" : status === "CHANNEL_ERROR" || status === "TIMED_OUT" ? "error" : "connecting");
      });

    return () => {
      if (orderRefreshTimer !== undefined) window.clearTimeout(orderRefreshTimer);
      for (const { timer } of pendingRows.values()) window.clearTimeout(timer);
      void supabase.removeChannel(channel);
      if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current);
      audioRef.current?.pause();
      cancelAudioRef.current?.pause();
    };
  }, [router, storeId, storeName, userId]);

  if (!storeId) return null;

  const saveNotices = (next: OrderNotice[]) => {
    noticesRef.current = next;
    setNotices(next);
  };

  const toggleSound = () => (soundEnabled ? disableSound() : void enableSound(true));

  const enableBrowserNotifications = async () => {
    if (!("Notification" in window)) {
      setPermission("unsupported");
      return;
    }
    const nextPermission = await window.Notification.requestPermission();
    setPermission(nextPermission);
  };

  const markAllRead = () => saveNotices(noticesRef.current.map((notice) => ({ ...notice, read: true })));

  /** Marks one platform notice read (the RPC checks membership), then opens the notices page. */
  const openPlatformNotice = async (notice: PlatformNotice) => {
    if (!notice.read) {
      const { error } = await createClient().rpc("mark_platform_notification_read", { requested_notice: notice.id, requested_store: storeId });
      if (!error) {
        setPlatformNotices((items) => items?.map((item) => item.id === notice.id ? { ...item, read: true } : item) ?? items);
        setPlatformUnread((count) => count === null ? count : Math.max(0, count - 1));
      }
    }
    setOpen(false);
    router.push("/dashboard/notifications");
  };
  /** Marks every unread platform notice of the store read for this member, like "Đánh dấu tất cả đã đọc" on the notices page. */
  const markAllPlatformRead = async () => {
    const supabase = createClient();
    const [list, reads] = await Promise.all([
      supabase.from("platform_notifications").select("id, platform_notification_recipients!inner(store_id)")
        .eq("platform_notification_recipients.store_id", storeId).order("created_at", { ascending: false }).limit(500),
      supabase.from("platform_notification_reads").select("notification_id").eq("store_id", storeId).eq("user_id", userId),
    ]);
    if (list.error || reads.error) return;
    const read = new Set((reads.data ?? []).map((row) => row.notification_id as string));
    await Promise.all((list.data ?? []).filter((row) => !read.has(row.id)).map((row) =>
      supabase.rpc("mark_platform_notification_read", { requested_notice: row.id, requested_store: storeId })));
    await Promise.all([fetchPlatformNotices(), fetchPlatformUnread()]);
    router.refresh();
  };

  return (
    <div className="order-notification-wrap">
      {toast && (
        <div className="order-notification-toast" data-kind={toast.kind} role="status" key={toast.id}>
          <span className="order-notification-toast-icon" aria-hidden="true"><SidebarIcon name={toastIcons[toast.kind]} /></span>
          <div className="order-notification-toast-body">
            <span><b>{toast.kind === "new_order" && !toast.table ? "Có đơn hàng mới" : noticeTitle(toast)}</b><strong>{toast.total.toLocaleString("vi-VN")}₫</strong></span>
            <span><code>{toast.code}</code><small>{noticeMeta(toast)}</small></span>
          </div>
          <Link className="order-notification-toast-action" href={noticeHref(toast)} onClick={() => {
            saveNotices(noticesRef.current.map((notice) => notice.id === toast.id ? { ...notice, read: true } : notice));
            setToast(null);
          }}>{toast.kind === "to_cook" ? "Mở bếp" : toast.table ? "Xem bàn" : "Xem đơn"}</Link>
          <button className="order-notification-toast-close" type="button" aria-label="Đóng thông báo" onClick={() => setToast(null)}><SidebarIcon name="close" /></button>
          {/* Runs for the 7 s the toast stays up (publishNotice); restarts with each new toast (key). */}
          <i className="order-notification-toast-timer" aria-hidden="true" />
        </div>
      )}
      <div className="order-notification-anchor">
        <button
          className="order-notification-bell"
          type="button"
          aria-label={badgeCount ? `${badgeCount} thông báo chưa xem` : "Thông báo"}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            if ("Notification" in window) setPermission(window.Notification.permission);
            else setPermission("unsupported");
            // Open on the tab that has something new: orders first, platform notices when only they are unread.
            if (!open) {
              if (unreadCount === 0 && (platformUnread ?? 0) > 0) showPlatformTab();
              else setTab("orders");
            }
            setOpen((value) => !value);
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
          {badgeCount > 0 && <span className="order-notification-count">{badgeCount > 99 ? "99+" : badgeCount}</span>}
        </button>
        {open && (
          <section className="order-notification-popover" role="dialog" aria-label="Thông báo">
            <header className="notice-center-head">
              <div className="notice-center-title">
                <b>Thông báo</b>
                {tab === "orders" && unreadCount > 0 && <button type="button" className="order-notification-mark" onClick={markAllRead}>Đánh dấu đã xem</button>}
                {tab === "platform" && (platformUnread ?? 0) > 0 && <button type="button" className="order-notification-mark" onClick={() => void markAllPlatformRead()}>Đánh dấu đã đọc</button>}
              </div>
              <div className="notice-center-tabs" role="tablist" aria-label="Loại thông báo">
                <button type="button" role="tab" id="notice-tab-orders" aria-controls="notice-panel" aria-selected={tab === "orders"} onClick={() => setTab("orders")}>
                  Đơn hàng{unreadCount > 0 && <span>{unreadCount > 99 ? "99+" : unreadCount}</span>}
                </button>
                <button type="button" role="tab" id="notice-tab-platform" aria-controls="notice-panel" aria-selected={tab === "platform"} onClick={showPlatformTab}>
                  Nền tảng{(platformUnread ?? 0) > 0 && <span>{(platformUnread ?? 0) > 99 ? "99+" : platformUnread}</span>}
                </button>
              </div>
            </header>
            {tab === "orders" ? <div className="notice-center-panel" id="notice-panel" role="tabpanel" aria-labelledby="notice-tab-orders">
            <small className={`order-notification-connection notice-center-status ${connection}`}><span />{connection === "connected" ? "Đang nhận đơn mới" : connection === "error" ? "Mất kết nối, đang thử lại" : "Đang kết nối…"}</small>
            <div className="order-notification-list">
              {notices.length ? notices.map((notice) => (
                <Link
                  className={`order-notification-item${notice.read ? "" : " unread"}`}
                  href={noticeHref(notice)}
                  key={notice.id}
                  onClick={() => {
                    saveNotices(noticesRef.current.map((item) => item.id === notice.id ? { ...item, read: true } : item));
                    setOpen(false);
                  }}
                >
                  <span className={`order-notification-icon ${notice.kind === "new_order" && notice.table ? "dine_in" : notice.kind}`} aria-hidden="true">
                    <svg viewBox="0 0 24 24">{notice.kind === "to_cook" ? <path d="M12 21c-4 0-7-3-7-7 0-3 2-5 3-7 1 2 2 3 3 3 0-3 1-5 3-7 1 3 5 6 5 11 0 4-3 7-7 7z" /> : notice.kind === "ready" ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : (notice.kind === "assigned" || notice.kind === "declined") ? <path d="M5 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM5 15l4-7h5l5 7M9 8l3 7h2M14 5h3" /> : notice.kind === "cancellation_request" ? <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 9l6 6m0-6-6 6" /> : notice.table ? <path d="M3 9h18M5 9v11M19 9v11M7 9V5h10v4" /> : <path d="M5 8h14l-1.2 12H6.2zM9 8V6a3 3 0 0 1 6 0v2M9 12h.01M15 12h.01" />}</svg>
                  </span>
                  <span className="order-notification-body">
                    <span className="order-notification-title"><b>{noticeTitle(notice)}</b><code>{notice.code}</code></span>
                    <span className="order-notification-meta">{noticeMeta(notice)}<b>{notice.total.toLocaleString("vi-VN")}₫</b></span>
                  </span>
                  <time className="order-notification-time" dateTime={notice.createdAt} title={new Date(notice.createdAt).toLocaleString("vi-VN")}>{timeAgo(notice.createdAt)}</time>
                  {!notice.read && <span className="order-notification-dot" aria-label="Chưa xem" />}
                </Link>
              )) : <div className="order-notification-empty"><span aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg></span><b>Chưa có thông báo</b><small>Đơn mới, món cần làm hay món đã xong sẽ hiện ở đây ngay khi có.</small></div>}
            </div>
            </div> : <div className="notice-center-panel" id="notice-panel" role="tabpanel" aria-labelledby="notice-tab-platform">
              <div className="order-notification-list">
                {platformNotices === null && !platformFailed ? <div className="order-notification-empty"><small>Đang tải thông báo…</small></div>
                  : platformFailed ? <div className="order-notification-empty"><b>Chưa tải được thông báo</b><small>Kiểm tra kết nối mạng rồi mở lại.</small></div>
                    : platformNotices?.length ? platformNotices.map((notice) => {
                      const kind = platformNoticeCategories[notice.category] ?? { label: notice.category, icon: "bell" as const };
                      return <Link
                        className={`order-notification-item platform-notice-item${notice.read ? "" : " unread"}`}
                        href="/dashboard/notifications"
                        key={notice.id}
                        onClick={(event) => { event.preventDefault(); void openPlatformNotice(notice); }}
                      >
                        <span className={`order-notification-icon platform-notice-icon is-${notice.category}`} aria-hidden="true"><SidebarIcon name={kind.icon} /></span>
                        <span className="order-notification-body">
                          <span className="order-notification-title"><b>{notice.title}</b></span>
                          <span className="platform-notice-text">{notice.body}</span>
                          <small className="platform-notice-kind">{kind.label}</small>
                        </span>
                        <time className="order-notification-time" dateTime={notice.createdAt} title={new Date(notice.createdAt).toLocaleString("vi-VN")}>{timeAgo(notice.createdAt)}</time>
                        {!notice.read && <span className="order-notification-dot" aria-label="Chưa đọc" />}
                      </Link>;
                    }) : <div className="order-notification-empty"><span aria-hidden="true"><SidebarIcon name="megaphone" /></span><b>Chưa có thông báo nền tảng</b><small>Tin bảo trì, tính năng mới hay nhắc gia hạn từ GrowDesk sẽ hiện ở đây.</small></div>}
              </div>
              <footer>
                <Link href="/dashboard/notifications" className="notice-center-all" onClick={() => setOpen(false)}>Xem tất cả thông báo</Link>
              </footer>
            </div>}
            {tab === "orders" && <footer>
              <button type="button" className={`order-notification-sound${soundEnabled ? " on" : ""}`} aria-pressed={soundEnabled} onClick={toggleSound}><span aria-hidden="true">{soundEnabled ? "🔔" : "🔕"}</span>{soundEnabled ? "Âm báo đang bật" : "Âm báo đang tắt"}</button>
              {/* Members who take orders get Web Push for new orders (migration 202612090015); the others keep
                  the in-page browser notifications. */}
              {wantsOrderNotice(permissions, "new_order", null) ? <OrderPushToggle storeId={storeId} /> : <>
                {permission === "default" && <button type="button" onClick={() => void enableBrowserNotifications()}>Bật thông báo trình duyệt</button>}
                {permission === "granted" && <span>Thông báo trình duyệt đã bật</span>}
                {permission === "denied" && <span>Thông báo trình duyệt đang bị chặn</span>}
                {permission === "unsupported" && <span>Trình duyệt không hỗ trợ thông báo</span>}
              </>}
            </footer>}
          </section>
        )}
      </div>
    </div>
  );
}

/** "Vừa xong", "5 phút trước", "2 giờ trước", or the date for older notices. */
function timeAgo(iso: string) {
  const minutes = Math.floor((new Date().getTime() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} giờ trước`;
  return new Date(iso).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

const ORDER_SOUND_URL = "/sounds/thongbaodonhang.mp3";
const CANCELLED_SOUND_URL = "/sounds/donhuy.mp3";
const SOUND_PREFERENCE_KEY = "growdesk-order-sound";
const TITLE_COUNT_PREFIX = /^\(\d+\+?\) /;

function readSoundPreference() {
  try { return localStorage.getItem(SOUND_PREFERENCE_KEY); } catch { return null; }
}
function saveSoundPreference(value: "on" | "off") {
  try { localStorage.setItem(SOUND_PREFERENCE_KEY, value); } catch { /* Storage disabled: the choice lasts for this page only. */ }
}

/** Unlocks audio inside a user gesture without making a sound (needed by Safari before later plays). */
async function unlockSound(audio: HTMLAudioElement) {
  audio.muted = true;
  try {
    await audio.play();
    audio.pause();
    audio.currentTime = 0;
  } finally {
    audio.muted = false;
  }
}

/** Restart the sound so back-to-back orders each play from the beginning. */
function restartSound(audio: HTMLAudioElement) {
  audio.currentTime = 0;
  return audio.play();
}

function playSound(audio: HTMLAudioElement) {
  // A rejected play (e.g. the browser revoked autoplay) must not break order notifications.
  void restartSound(audio).catch(() => undefined);
}
