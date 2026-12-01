import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getMyPendingLegalVersions, legalAcceptancePath } from "./documents";

/*
 * Merchant pages call this after the account check: while a required legal version is not accepted,
 * the user is sent to /chap-thuan. Nothing is pending until an admin publishes a version that
 * requires acceptance, so this changes nothing before then.
 *
 * It is a compliance step, not an access control (RLS keeps protecting the data), so a database
 * error lets the user through instead of locking every merchant out; the next page load asks again.
 */
const pendingForRequest = cache(async () => {
  const result = await getMyPendingLegalVersions(await createClient());
  if (result.error) {
    console.error("legal acceptance check failed", result.error.code);
    return [];
  }
  return result.data ?? [];
});

/** Once per request, however many layouts and pages call it. */
export async function requireLegalAcceptance() {
  if ((await pendingForRequest()).length) redirect(legalAcceptancePath);
}
