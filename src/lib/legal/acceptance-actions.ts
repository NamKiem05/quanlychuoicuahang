"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { legalAcceptancePath, legalAcceptanceStatement, legalErrorMessage } from "./documents";

/*
 * Records the signed-in user's decision on the legal versions shown to them. The user always comes
 * from the session (auth.uid() inside record_legal_decision); the database accepts only the versions
 * currently in effect. The statement is fixed here, never taken from the browser.
 */

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function recordLegalDecision(input: {
  versionIds: string[];
  decision: "accepted" | "declined";
}): Promise<{ ok: true; recorded: number } | { ok: false; error: string }> {
  const versionIds = Array.isArray(input?.versionIds) ? [...new Set(input.versionIds)] : [];
  if (!versionIds.length || versionIds.length > 10 || !versionIds.every((id) => typeof id === "string" && uuidPattern.test(id))) {
    return { ok: false, error: "Danh sách văn bản không hợp lệ. Hãy tải lại trang." };
  }
  if (input.decision !== "accepted" && input.decision !== "declined") return { ok: false, error: "Lựa chọn không hợp lệ." };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) return { ok: false, error: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." };

  // Supporting details only; the acceptance itself is the signed-in request plus the version ids.
  const requestHeaders = await headers();
  const evidence = {
    statement: input.decision === "accepted" ? legalAcceptanceStatement : "Không đồng ý",
    user_agent: (requestHeaders.get("user-agent") ?? "").slice(0, 300),
    ip: (requestHeaders.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64),
  };
  const result = await supabase.rpc("record_legal_decision", {
    requested_versions: versionIds,
    requested_decision: input.decision,
    request_source: legalAcceptancePath,
    request_evidence: evidence,
  });
  if (result.error) return { ok: false, error: legalErrorMessage(result.error) };
  return { ok: true, recorded: Number(result.data ?? 0) };
}
