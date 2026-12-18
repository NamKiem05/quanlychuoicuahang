import { createHash, randomBytes, randomInt } from "node:crypto";
import { after } from "next/server";
import { monitorRoute } from "@/lib/monitoring/collector";
import { createAdminClient } from "@/lib/supabase/admin";
import { applicationMailer } from "@/lib/email/smtp";
import { lookupPhone } from "@/lib/phone";

/**
 * A guest's order history on a food store's website (the "Đơn hàng" page), proven by email:
 *   request: phone + email → a 6-digit code is emailed, only if the store has an order with both
 *   verify:  phone + email + code → a 30-day session token and the orders
 *   list:    token → the orders again (later visits)
 *   end:     token → the session is closed
 * The answer to "request" is the same whether or not anything matched, so nobody learns who ordered where:
 * the email goes out after the response (same timing either way) and a failed send is only logged.
 * All checks live in the guest_order_history_* functions (service role only, see migration 202612070003).
 */
type Body = { action?: unknown; storeSlug?: unknown; phone?: unknown; email?: unknown; code?: unknown; token?: unknown };

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const text = (value: unknown, max: number) => typeof value === "string" && value.length <= max ? value.trim() : "";
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}

/** The code is stored hashed together with who and where it was sent for. */
const codeHash = (storeId: string, phoneDigits: string, email: string, code: string) => sha256(`${storeId}:${phoneDigits}:${email}:${code}`);

async function handle(request: Request) {
  if (!sameOrigin(request)) return json({ error: "invalid_origin" }, 403);
  let body: Body;
  try { body = await request.json() as Body; } catch { return json({ error: "invalid_request" }, 400); }
  if (!body || typeof body !== "object") return json({ error: "invalid_request" }, 400);

  const action = text(body.action, 10);
  const storeSlug = text(body.storeSlug, 80).toLowerCase();
  if (!["request", "verify", "list", "end"].includes(action) || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(storeSlug)) {
    return json({ error: "invalid_request" }, 400);
  }

  const admin = createAdminClient();
  const { data: store } = await admin.from("stores").select("id, name").eq("slug", storeSlug).eq("status", "active").maybeSingle();
  if (!store) return json({ error: "store_not_found" }, 404);

  if (action === "list" || action === "end") {
    const token = text(body.token, 64);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return json({ error: "session_expired" }, 401);
    if (action === "end") {
      await admin.rpc("guest_order_history_end", { requested_token_hash: sha256(token) });
      return json({ ok: true });
    }
    const { data, error } = await admin.rpc("guest_order_history_list", { requested_store_id: store.id, requested_token_hash: sha256(token) });
    if (error) return json({ error: "unavailable" }, 503);
    if (data === null) return json({ error: "session_expired" }, 401);
    return json({ orders: data });
  }

  const phone = text(body.phone, 20);
  const phoneDigits = lookupPhone(phone).replace(/\D/g, "");
  const email = text(body.email, 254).toLowerCase();
  if (phoneDigits.length < 9 || phoneDigits.length > 16 || !/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(email)) {
    return json({ error: "invalid_request" }, 400);
  }

  if (action === "request") {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const { data: outcome, error } = await admin.rpc("guest_order_history_request", {
      requested_store_id: store.id, requested_phone: phoneDigits, requested_email: email,
      requested_code_hash: codeHash(store.id, phoneDigits, email, code),
    });
    if (error) return json({ error: "unavailable" }, 503);
    if (outcome === "rate_limited") return json({ error: "rate_limited" }, 429);
    if (outcome === "send") after(async () => {
      const storeName = escapeHtml(store.name);
      try {
        const { transporter, from } = await applicationMailer();
        await transporter.sendMail({
          from,
          to: email,
          subject: `${code} là mã xem đơn hàng tại ${store.name}`,
          text: [`Mã xem đơn hàng của bạn tại ${store.name}: ${code}`, "Mã có hiệu lực trong 10 phút.", "Nếu bạn không yêu cầu mã này, hãy bỏ qua email."].join("\n\n"),
          html: `
            <div style="margin:0;padding:32px 12px;background:#f4f7fc;font-family:Arial,sans-serif;color:#172b46">
              <div style="max-width:520px;margin:0 auto;padding:28px;border:1px solid #dfe8f4;border-radius:16px;background:#ffffff">
                <p style="margin:0 0 10px;color:#156fec;font-size:12px;font-weight:bold;letter-spacing:1px">${storeName} · XEM ĐƠN HÀNG</p>
                <h1 style="margin:0 0 14px;font-size:22px">Mã xác nhận của bạn</h1>
                <p style="margin:0 0 18px;color:#52657e;line-height:1.6">Nhập mã này trên trang Đơn hàng của ${storeName} để xem các đơn bạn đã đặt.</p>
                <p style="margin:0 0 18px;padding:16px;border-radius:12px;background:#e8f1fc;color:#19498d;font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center">${code}</p>
                <p style="margin:0;color:#52657e;font-size:13px">Mã có hiệu lực trong 10 phút. Nếu bạn không yêu cầu mã này, hãy bỏ qua email.</p>
              </div>
            </div>`,
        });
      } catch {
        console.warn("[store-orders] order history code email could not be sent");
      }
    });
    return json({ ok: true });
  }

  // verify
  const code = text(body.code, 6);
  if (!/^\d{6}$/.test(code)) return json({ error: "invalid_code" }, 400);
  const token = randomBytes(32).toString("base64url");
  const { data: outcome, error } = await admin.rpc("guest_order_history_verify", {
    requested_store_id: store.id, requested_phone: phoneDigits, requested_email: email,
    requested_code_hash: codeHash(store.id, phoneDigits, email, code), requested_token_hash: sha256(token),
  });
  if (error) return json({ error: "unavailable" }, 503);
  if (outcome === "expired") return json({ error: "code_expired" }, 400);
  if (outcome !== "ok") return json({ error: "invalid_code" }, 400);
  const { data: orders } = await admin.rpc("guest_order_history_list", { requested_store_id: store.id, requested_token_hash: sha256(token) });
  return json({ token, orders: orders ?? [] });
}

export const POST = monitorRoute("/api/store-orders", "POST", handle);
