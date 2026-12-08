"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";

/** Reloads the page every 8 s while a payment is pending; `silent` keeps the check without the button. */
export default function PaymentRefresh({ silent = false }: { silent?: boolean }) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!document.hidden && !refreshing) startTransition(() => router.refresh());
    }, 8000);
    return () => window.clearInterval(interval);
  }, [refreshing, router]);

  if (silent) return null;
  return (
    <button type="button" className="secondary-submit" onClick={() => startTransition(() => router.refresh())} disabled={refreshing}>
      {refreshing ? "Đang kiểm tra…" : "Kiểm tra thanh toán"}
    </button>
  );
}
