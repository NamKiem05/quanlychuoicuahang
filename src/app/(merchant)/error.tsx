"use client";

import LoadError, { type LoadErrorProps } from "@/components/ui/load-error";

/** The dashboard layout itself failed (session, account or store check), or a merchant page outside it. */
export default function MerchantError(props: LoadErrorProps) {
  return <main className="load-error-screen"><LoadError {...props} /></main>;
}
