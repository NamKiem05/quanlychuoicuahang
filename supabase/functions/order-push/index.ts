// Edge Function "order-push": Web Push notifications for new orders (migration 202612090015).
//
//   GET  -> { publicKey }   the VAPID public key the dashboard subscribes with (public by design).
//   POST -> called only by database triggers through pg_net, with header x-order-push-secret.
//           Body { order_id, actor_id }: a new order. Sends one Web Push notification to every store
//           device returned by order_push_targets() and deletes devices reported gone (404 / 410).
//           Body { event_id }: a change to a customer's order (migration 202612210003). Sends one
//           notification through Expo to every app device returned by customer_push_targets() and
//           deletes devices Expo reports as no longer registered.
//
// Deployed with --no-verify-jwt: the database call carries the shared secret instead of a user JWT.
// Secrets (supabase secrets set, per project): ORDER_PUSH_SECRET (same value as Vault
// order_push_secret), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (e.g. https://growdesk.vn).
// Optional: EXPO_ACCESS_TOKEN, only if "enhanced push security" is turned on for the Expo project.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the runtime.

import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

type Target = {
  subscription_id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
  store_name: string;
  public_code: string;
  fulfillment: string;
  table_name: string | null;
  total_vnd: number;
  customer_name: string | null;
};

const env = (name: string) => Deno.env.get(name) ?? "";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" },
  });

/** Constant-time comparison, so the secret cannot be guessed from response timing. */
function sameSecret(given: string, expected: string) {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0 && expected.length > 0;
}

const money = (value: number) => `${Number(value).toLocaleString("vi-VN")}₫`;

/** What the notification says: online orders open the online board, table orders the table board. */
function message(target: Target) {
  if (target.fulfillment === "dine_in") {
    return {
      title: `${target.table_name ?? "Bàn"} gọi món · ${target.store_name}`,
      body: `Đơn ${target.public_code} · ${money(target.total_vnd)}`,
      url: "/dashboard/table-orders",
    };
  }
  const how = target.fulfillment === "delivery" ? "Giao tận nơi" : "Lấy tại quán";
  return {
    title: `Đơn mới · ${target.store_name}`,
    body: `${target.public_code} · ${how} · ${money(target.total_vnd)}${target.customer_name ? ` · ${target.customer_name}` : ""}`,
    url: "/dashboard/online-orders",
  };
}

type CustomerTarget = {
  token_id: string;
  token: string;
  event_type: string;
  new_value: string | null;
  order_id: string;
  public_code: string;
  store_name: string;
};

const statusText: Record<string, [string, string] | undefined> = {
  confirmed: ["Cửa hàng đã nhận đơn", "đã được xác nhận."],
  preparing: ["Đang chuẩn bị món", "đang được chuẩn bị."],
  ready: ["Đơn đã sẵn sàng", "đã làm xong."],
  out_for_delivery: ["Đơn đang được giao", "đang trên đường tới bạn."],
  completed: ["Đơn đã hoàn tất", "Cảm ơn bạn! Hãy đánh giá bữa ăn nhé."],
  cancelled: ["Đơn đã bị hủy", "đã bị hủy."],
  rejected: ["Cửa hàng từ chối đơn", "không được cửa hàng nhận."],
};

/** What the customer sees, as in the app's notification list; null for changes not worth a push. */
function customerMessage(target: CustomerTarget): { title: string; body: string } | null {
  const order = `Đơn #${target.public_code} tại ${target.store_name}`;
  const value = target.new_value ?? "";
  switch (target.event_type) {
    case "status": {
      const text = statusText[value];
      if (!text) return null;
      return { title: text[0], body: value === "completed" ? `${order}. ${text[1]}` : `${order} ${text[1]}` };
    }
    case "payment":
      if (value === "paid") return { title: "Đã nhận thanh toán", body: `${order} đã được thanh toán.` };
      if (value === "refunded") return { title: "Đã hoàn tiền", body: `${order} đã được hoàn tiền.` };
      return null;
    case "cancellation":
      if (value === "approved") return { title: "Yêu cầu hủy được chấp nhận", body: `${order} đã được hủy.` };
      if (value === "rejected") return { title: "Yêu cầu hủy bị từ chối", body: `${order} vẫn tiếp tục được xử lý.` };
      return null;
    case "refund": {
      const amount = Number(value);
      return { title: "Đã hoàn tiền", body: Number.isFinite(amount) && amount > 0 ? `${money(amount)} cho ${order}.` : `${order}.` };
    }
    default:
      return null;
  }
}

/** One order event -> the customer's phones, through the Expo push service. */
async function notifyCustomer(eventId: number) {
  const supabase = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data, error } = await supabase.rpc("customer_push_targets", { target_event: eventId });
  if (error) {
    console.error("customer_push_targets failed", error.message);
    return json({ error: "targets_failed" }, 500);
  }
  const targets = (data ?? []) as CustomerTarget[];
  const text = targets.length ? customerMessage(targets[0]) : null;
  if (!text) return json({ sent: 0, removed: 0 });

  const messages = targets.map((target) => ({
    to: target.token,
    title: text.title,
    body: text.body,
    sound: "thongbaoapp.mp3",
    priority: "high",
    channelId: "orders",
    data: { orderId: target.order_id, code: target.public_code },
  }));
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (env("EXPO_ACCESS_TOKEN")) headers.Authorization = `Bearer ${env("EXPO_ACCESS_TOKEN")}`;

  const delivered: string[] = [];
  const gone: string[] = [];
  // Expo takes at most 100 messages per request.
  for (let start = 0; start < messages.length; start += 100) {
    const batch = messages.slice(start, start + 100);
    try {
      const response = await fetch("https://exp.host/--/api/v2/push/send", { method: "POST", headers, body: JSON.stringify(batch) });
      const result = await response.json().catch(() => null) as { data?: { status: string; details?: { error?: string } }[] } | null;
      if (!response.ok || !Array.isArray(result?.data)) {
        console.error("expo push failed", response.status);
        continue;
      }
      result.data.forEach((ticket, index) => {
        const target = targets[start + index];
        if (!target) return;
        if (ticket.status === "ok") delivered.push(target.token_id);
        else if (ticket.details?.error === "DeviceNotRegistered") gone.push(target.token_id);
        else console.error("expo push ticket", ticket.details?.error ?? "error");
      });
    } catch (sendError) {
      console.error("expo push failed", (sendError as Error).message);
    }
  }

  if (gone.length) await supabase.from("customer_push_tokens").delete().in("id", gone);
  if (delivered.length) await supabase.from("customer_push_tokens").update({ last_success_at: new Date().toISOString() }).in("id", delivered);
  return json({ sent: delivered.length, removed: gone.length });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "GET, OPTIONS" } });
  }
  if (request.method === "GET") {
    const publicKey = env("VAPID_PUBLIC_KEY");
    return publicKey ? json({ publicKey }) : json({ error: "not_configured" }, 503);
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!sameSecret(request.headers.get("x-order-push-secret") ?? "", env("ORDER_PUSH_SECRET"))) {
    return json({ error: "forbidden" }, 403);
  }

  let orderId = "";
  let actorId: string | null = null;
  let eventId = 0;
  try {
    const body = await request.json();
    eventId = Number(body?.event_id ?? 0);
    orderId = String(body?.order_id ?? "");
    actorId = body?.actor_id ? String(body.actor_id) : null;
  } catch {
    return json({ error: "invalid_body" }, 400);
  }
  if (Number.isSafeInteger(eventId) && eventId > 0) return notifyCustomer(eventId);
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return json({ error: "invalid_order" }, 400);

  const publicKey = env("VAPID_PUBLIC_KEY");
  const privateKey = env("VAPID_PRIVATE_KEY");
  if (!publicKey || !privateKey) return json({ error: "not_configured" }, 503);
  webpush.setVapidDetails(env("VAPID_SUBJECT") || "https://growdesk.vn", publicKey, privateKey);

  const supabase = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data, error } = await supabase.rpc("order_push_targets", { target_order: orderId, skip_user: actorId });
  if (error) {
    console.error("order_push_targets failed", error.message);
    return json({ error: "targets_failed" }, 500);
  }

  const targets = (data ?? []) as Target[];
  const delivered: string[] = [];
  const gone: string[] = [];
  await Promise.all(targets.map(async (target) => {
    const { title, body, url } = message(target);
    try {
      await webpush.sendNotification(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth_key } },
        JSON.stringify({ title, body, url, tag: `order-${orderId}` }),
        { TTL: 60 * 30, urgency: "high" },
      );
      delivered.push(target.subscription_id);
    } catch (sendError) {
      const status = (sendError as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) gone.push(target.subscription_id);
      else console.error("push failed", status ?? (sendError as Error).message);
    }
  }));

  if (gone.length) await supabase.from("push_subscriptions").delete().in("id", gone);
  if (delivered.length) await supabase.from("push_subscriptions").update({ last_success_at: new Date().toISOString() }).in("id", delivered);
  return json({ sent: delivered.length, removed: gone.length });
});
