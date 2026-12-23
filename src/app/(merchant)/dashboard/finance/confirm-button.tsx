"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** Submit button that asks first (deleting an expense, recording a refund). */
export default function ConfirmButton({ message, children, className = "fi-text-button is-danger" }: { message: string; children: ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending}
      onClick={(event) => { if (!window.confirm(message)) event.preventDefault(); }}>
      {pending ? "Đang xử lý…" : children}
    </button>
  );
}
