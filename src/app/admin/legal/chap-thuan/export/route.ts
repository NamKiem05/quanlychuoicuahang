import { monitorRoute } from "@/lib/monitoring/collector";
import { createClient } from "@/lib/supabase/server";
import { csvCell, invoiceExportAuthStatus } from "@/lib/admin/invoice-export";
import { liveSessionStatus } from "@/lib/platform-account";
import { readAcceptanceFilters } from "@/lib/legal/acceptance-filters";
import { listLegalAcceptances } from "@/lib/legal/documents";

/*
 * CSV of the acceptance log with the same filters as /admin/legal/chap-thuan. Platform admins only;
 * the RPC checks the admin and the live session again. Cells are escaped against spreadsheet formulas.
 */

export const maxDuration = 60;
const pageSize = 1000;
const maxRows = 50_000;
const headers = ["Thời điểm (UTC)", "Email", "Tài liệu", "Phiên bản", "Quyết định", "Cách ghi nhận", "Nguồn", "Nội dung đồng ý", "Phiên đăng nhập", "Giờ trên thiết bị", "Trình duyệt", "IP (tham khảo)"];
const text = (value: unknown) => (typeof value === "string" ? value : "");
const plain = (message: string, status: number) => new Response(message, { status, headers: { "Cache-Control": "private, no-store" } });

async function handle(request: Request) {
  const params = new URL(request.url).searchParams;
  const filters = readAcceptanceFilters(Object.fromEntries(params.entries()));
  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return plain("Không tải được báo cáo.", 500);
  }
  const auth = await invoiceExportAuthStatus(supabase, "content.manage");
  if (auth !== 200) return plain(auth === 401 ? "Unauthorized" : auth === 403 ? "Forbidden" : "Không tải được báo cáo.", auth);
  const session = await liveSessionStatus(supabase);
  if (session === "expired") return plain("Phiên làm việc đã hết hạn.", 401);
  if (session !== "active") return plain("Chưa thể xác minh phiên làm việc.", 503);

  const lines = [headers.map(csvCell).join(",")];
  for (let offset = 0; ; offset += pageSize) {
    if (request.signal.aborted) return plain("Đã hủy.", 499);
    const page = await listLegalAcceptances(supabase, { ...filters.rpc, pageSize, offset });
    if (page.error || !page.data) return plain("Không tải được báo cáo.", 500);
    if (Number(page.total) > maxRows) return plain("Thu hẹp bộ lọc để xuất tối đa 50.000 bản ghi.", 413);
    for (const row of page.data) {
      lines.push([
        row.created_at, row.email, row.document_title, row.version_number,
        row.decision === "accepted" ? "Đồng ý" : "Từ chối",
        row.method === "signup_form" ? "Form đăng ký" : "Trang chấp thuận",
        row.source, text(row.evidence.statement), row.session_id ?? "", text(row.evidence.client_time),
        text(row.evidence.user_agent), text(row.evidence.ip),
      ].map(csvCell).join(","));
    }
    if (page.data.length < pageSize) break;
  }

  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="lich-su-chap-thuan.csv"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const GET = monitorRoute("/admin/legal/chap-thuan/export", "GET", handle);
