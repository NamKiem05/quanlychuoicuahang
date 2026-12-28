import type { ReactNode } from "react";
import ConfirmButton from "@/components/ui/confirm-submit";

/** A submit button with a name/value (the intent of the form) that asks before it sends. */
export default function ConfirmSubmit({ className = "fi-button", ...props }: {
  message: string; name: string; value: string; className?: string; confirmLabel?: string; danger?: boolean; children: ReactNode;
}) {
  return <ConfirmButton className={className} {...props} />;
}
