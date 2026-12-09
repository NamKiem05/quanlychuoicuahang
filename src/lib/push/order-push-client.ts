"use client";

import { createClient } from "@/lib/supabase/client";

/**
 * Browser side of Web Push for new orders (migration 202612090015, Edge Function order-push).
 * A device subscribes once per store: the service worker gets a push subscription with the
 * VAPID public key from the function, then save_push_subscription stores it for this member.
 */
export type PushState = "unsupported" | "ios-install" | "denied" | "off" | "on";

const swUrl = "/dashboard-sw.js";
const swScope = "/dashboard/";
/** Set when the member turns pushes off for a store, so opening the app does not turn them back on. */
const optOutKey = (storeId: string) => `growdesk-order-push-off:${storeId}`;

function setOptOut(storeId: string, off: boolean) {
  try {
    if (off) localStorage.setItem(optOutKey(storeId), "1");
    else localStorage.removeItem(optOutKey(storeId));
  } catch { /* private mode */ }
}

function hasOptedOut(storeId: string) {
  try { return localStorage.getItem(optOutKey(storeId)) === "1"; } catch { return false; }
}

/** The invite at the top of the dashboard (order-push-prompt.tsx) waits this long after "Để sau" or turning off. */
const snoozeDays = 3;
const snoozeKey = (storeId: string) => `growdesk-order-push-snooze:${storeId}`;

export function snoozeOrderPushPrompt(storeId: string) {
  try { localStorage.setItem(snoozeKey(storeId), String(Date.now() + snoozeDays * 86_400_000)); } catch { /* private mode */ }
}

export function orderPushPromptSnoozed(storeId: string) {
  try { return Number(localStorage.getItem(snoozeKey(storeId)) ?? 0) > Date.now(); } catch { return false; }
}

/** Fired after this device is turned on or off for a store, so every switch on the page follows. */
export const orderPushEvent = "growdesk:order-push";
export type OrderPushEventDetail = { storeId: string; state: PushState };

function announce(storeId: string, state: PushState) {
  window.dispatchEvent(new CustomEvent<OrderPushEventDetail>(orderPushEvent, { detail: { storeId, state } }));
  return state;
}

export function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration(swScope)) ?? navigator.serviceWorker.register(swUrl, { scope: swScope });
}

/** VAPID key from base64url to the bytes PushManager.subscribe expects. */
function keyBytes(base64url: string) {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/** Whether this device gets pushes for the store right now. */
export async function orderPushState(storeId: string): Promise<PushState> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    // iPhone Safari only offers Web Push once GrowDesk is installed on the home screen (iOS 16.4+).
    return isIos() && !isStandalone() ? "ios-install" : "unsupported";
  }
  if (Notification.permission === "denied") return "denied";
  const subscription = await (await registration()).pushManager.getSubscription();
  if (!subscription || Notification.permission !== "granted") return "off";
  const { data } = await createClient().from("push_subscriptions").select("id").eq("store_id", storeId).eq("endpoint", subscription.endpoint).maybeSingle();
  return data ? "on" : "off";
}

/** Asks for permission, subscribes this device and saves it for the store. Returns the new state. */
export async function enableOrderPush(storeId: string): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return announce(storeId, permission === "denied" ? "denied" : "off");
  setOptOut(storeId, false);
  return announce(storeId, await subscribeAndSave(storeId));
}

/**
 * On opening the app: when this device already allows notifications and the member has not turned
 * pushes off for the store, subscribe again without asking (new store, or a subscription the
 * browser or the server dropped). Returns the state afterwards.
 */
export async function resumeOrderPush(storeId: string): Promise<PushState> {
  const state = await orderPushState(storeId);
  if (state !== "off" || Notification.permission !== "granted" || hasOptedOut(storeId)) return state;
  return subscribeAndSave(storeId);
}

/** Whether the member turned pushes off for this store on this device. */
export function orderPushOptedOut(storeId: string) {
  return hasOptedOut(storeId);
}

/** The VAPID public key (public by design) is kept on the device so turning on does not wait for the function. */
const publicKeyCache = "growdesk-order-push-key";

async function fetchPublicKey(supabase: ReturnType<typeof createClient>) {
  const { data, error } = await supabase.functions.invoke<{ publicKey?: string }>("order-push", { method: "GET" });
  if (error || !data?.publicKey) throw new Error("push_not_configured");
  try { localStorage.setItem(publicKeyCache, data.publicKey); } catch { /* private mode */ }
  return data.publicKey;
}

/** The cached key at once (checked again in the background, in case the keys were ever rotated), else the function. */
async function publicKey(supabase: ReturnType<typeof createClient>) {
  let cached: string | null = null;
  try { cached = localStorage.getItem(publicKeyCache); } catch { /* private mode */ }
  if (!cached) return fetchPublicKey(supabase);
  void fetchPublicKey(supabase).catch(() => undefined);
  return cached;
}

/**
 * The registration once its worker is active. Not navigator.serviceWorker.ready: that waits for a worker
 * whose scope covers the current page, and /dashboard (the overview) lies outside the scope /dashboard/,
 * so it never settles there.
 */
async function readyRegistration() {
  const reg = await registration();
  if (reg.active) return reg;
  const worker = reg.installing ?? reg.waiting;
  if (!worker) throw new Error("push_worker_missing");
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("push_worker_timeout")), 15_000);
    const check = () => {
      if (worker.state === "activated") { window.clearTimeout(timer); resolve(); }
      else if (worker.state === "redundant") { window.clearTimeout(timer); reject(new Error("push_worker_failed")); }
    };
    worker.addEventListener("statechange", check);
    check(); // it may have activated before the listener was added
  });
  return reg;
}

async function subscribeAndSave(storeId: string): Promise<PushState> {
  const supabase = createClient();
  // The key and the service worker are independent: wait for both at once.
  const [key, reg] = await Promise.all([publicKey(supabase), readyRegistration()]);
  let subscription = await reg.pushManager.getSubscription();
  // A subscription made with another key (keys rotated) cannot receive our pushes: make a new one.
  const currentKey = subscription?.options.applicationServerKey;
  if (subscription && currentKey && btoa(String.fromCharCode(...new Uint8Array(currentKey))) !== btoa(String.fromCharCode(...keyBytes(key)))) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });

  const json = subscription.toJSON();
  const { error } = await supabase.rpc("save_push_subscription", {
    target_store: storeId,
    sub_endpoint: subscription.endpoint,
    sub_p256dh: json.keys?.p256dh ?? "",
    sub_auth: json.keys?.auth ?? "",
    sub_user_agent: navigator.userAgent,
  });
  if (error) throw new Error("push_save_failed");
  return "on";
}

/** Stops pushes for this store on this device (the browser subscription stays for other stores). */
export async function disableOrderPush(storeId: string): Promise<PushState> {
  const subscription = await (await registration()).pushManager.getSubscription();
  if (subscription) {
    const { error } = await createClient().rpc("delete_push_subscription", { target_store: storeId, sub_endpoint: subscription.endpoint });
    if (error) throw new Error("push_delete_failed");
  }
  setOptOut(storeId, true);
  // Turned off on purpose: the invite comes back only after a few days, as a reminder.
  snoozeOrderPushPrompt(storeId);
  return announce(storeId, "off");
}
