import { createClient } from "@/lib/supabase/server";
import { liveSessionStatus } from "@/lib/platform-account";
import { csvCell, invoiceExportAuthStatus } from "@/lib/admin/invoice-export";
import { ExportTooLarge } from "@/lib/admin/directory-rows";

export { accountDirectoryHeader, accountDirectoryRows, storeDirectoryHeader, storeDirectoryRows } from "@/lib/admin/directory-rows";
/** Checks the caller before any data is read: signed in, live session, and the given admin permission. */
export async function directoryExportGuard(permission: string): Promise<Response | null> {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const supabase = await createClient();
    const status = await invoiceExportAuthStatus(supabase, permission);
    if (status === 401) return new Response("Unauthorized", { status, headers });
    if (status === 403) return new Response("Forbidden", { status, headers });
    if (status !== 200) return new Response("Không tải được dữ liệu.", { status: 500, headers });
    const session = await liveSessionStatus(supabase);
    if (session === "expired") return new Response("Phiên làm việc đã hết hạn.", { status: 401, headers });
    if (session !== "active") return new Response("Chưa thể xác minh phiên làm việc.", { status: 503, headers });
    return null;
  } catch {
    return new Response("Không tải được dữ liệu.", { status: 500, headers });
  }
}

/** UTF-8 with a byte order mark so Excel shows Vietnamese correctly. */
export function csvResponse(filename: string, header: string[], rows: unknown[][]) {
  const body = "﻿" + [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function exportFailure(error: unknown) {
  if (error instanceof ExportTooLarge) return new Response("Danh sách quá lớn để xuất một lần.", { status: 413 });
  return new Response("Không tải được dữ liệu.", { status: 500 });
}

