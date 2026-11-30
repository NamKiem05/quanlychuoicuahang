/** Host shown before a store link (e.g. "growdesk.vn/"); empty when the app URL is not configured. */
export function storeUrlPrefix() {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "");
    return url.protocol === "http:" || url.protocol === "https:" ? `${url.host}/` : "";
  } catch {
    return "";
  }
}
