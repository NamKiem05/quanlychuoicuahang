"use client";
import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** One store row: shows "Đang chuyển…" while the selection is being saved, so a tap never looks ignored. */
export default function StoreChoiceButton({ disabled, current, children }: { disabled: boolean; current: boolean; children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={current ? "is-current" : undefined} disabled={disabled || pending} aria-busy={pending || undefined} aria-current={current || undefined}>
      {children}
      <span className="select-store-go" aria-hidden={!pending}>
        {pending ? "Đang chuyển…" : <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>}
      </span>
    </button>
  );
}
