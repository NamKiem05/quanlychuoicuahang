import "server-only";
import { headers } from "next/headers";

/**
 * Public origin of the app for links that leave the browser (printed QR codes): NEXT_PUBLIC_APP_URL
 * when it is a valid http(s) URL, otherwise the host of the current request.
 */
export async function getAppOrigin() {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // Fall back to the request host below.
    }
  }
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto")?.split(",")[0].trim() || "https";
  return host ? `${protocol}://${host}` : "";
}

/** Address a table's QR code opens (the customer ordering page, built in /ban/[token]). */
export function tableOrderUrl(origin: string, qrToken: string) {
  return `${origin}/ban/${qrToken}`;
}
