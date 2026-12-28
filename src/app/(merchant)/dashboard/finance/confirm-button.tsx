import type { ReactNode } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";

/** Submit button that asks first (deleting an expense, recording a refund). */
export default function ConfirmButton({ message, children, className = "fi-text-button is-danger" }: { message: string; children: ReactNode; className?: string }) {
  return <ConfirmSubmit message={message} className={className} danger={className.includes("is-danger")}>{children}</ConfirmSubmit>;
}
