"use client";

import { useState } from "react";

/** Copies the full storefront URL: an absolute store link as is, a path on the current origin. */
export default function CopyStoreLink({ path }: { path: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 2500);
  }
  return (
    <button type="button" className="copy-store-link" onClick={() => void copy()} aria-live="polite">
      {state === "copied" ? "Đã sao chép link ✓" : state === "failed" ? "Chưa sao chép được, hãy thử lại" : "Sao chép link quán"}
    </button>
  );
}
