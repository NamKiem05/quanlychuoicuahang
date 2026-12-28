"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

/** Re-renders the server page, which runs the service checks again. */
export default function RecheckButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <button type="button" className="ui-btn ui-btn-sm" disabled={pending} aria-busy={pending} onClick={() => startTransition(() => router.refresh())}>
    {pending ? "Đang kiểm tra…" : "Kiểm tra lại"}
  </button>;
}
