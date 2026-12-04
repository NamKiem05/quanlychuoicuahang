"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

/** Re-renders the server page, which runs the service checks again. */
export default function RecheckButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <button type="button" className="mon-recheck" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
    <span aria-hidden="true">↻</span>{pending ? "Đang kiểm tra…" : "Kiểm tra lại"}
  </button>;
}
