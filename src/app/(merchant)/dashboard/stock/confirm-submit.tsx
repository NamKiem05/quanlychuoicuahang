"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** A submit button with a name/value (the intent of the form) that asks before it sends. */
export default function ConfirmSubmit({ message, name, value, className = "fi-button", children }: {
  message: string; name: string; value: string; className?: string; children: ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} className={className} disabled={pending}
      onClick={(event) => { if (!window.confirm(message)) event.preventDefault(); }}>
      {pending ? "Đang xử lý…" : children}
    </button>
  );
}
