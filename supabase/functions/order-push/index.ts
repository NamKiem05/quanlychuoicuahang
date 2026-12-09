// Edge Function "order-push": Web Push notifications for new orders (migration 202612090015).
//
//   GET  -> { publicKey }   the VAPID public key the dashboard subscribes with (public by design).
//   POST -> called only by the orders trigger through pg_net, with header x-order-push-secret.
//           Body { order_id, actor_id }. Sends one notification to every device returned by
//           order_push_targets() and deletes devices the push service reports as gone (404 / 410).
//
// Deployed with --no-verify-jwt: the database call carries the shared secret instead of a user JWT.
// Secrets (supabase secrets set, per project): ORDER_PUSH_SECRET (same value as Vault
// order_push_secret), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (e.g. https://growdesk.vn).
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
  try {
    const body = await request.json();
    orderId = String(body?.order_id ?? "");
    actorId = body?.actor_id ? String(body.actor_id) : null;
  } catch {
    return json({ error: "invalid_body" }, 400);
  }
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
