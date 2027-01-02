import { join } from "node:path";
import pdfmake from "pdfmake";
import { invoiceExportAuthStatus } from "@/lib/admin/invoice-export";
import { legalDateTime, legalTypeFromSlug } from "@/lib/legal/admin";
import { getAdminLegalDocument, getAdminLegalVersion, type LegalVersionState } from "@/lib/legal/documents";
import { legalPdfDefinition } from "@/lib/legal/pdf";
import { monitorRoute } from "@/lib/monitoring/collector";
import { liveSessionStatus } from "@/lib/platform-account";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { createClient } from "@/lib/supabase/server";

/*
 * One version of a legal document as a PDF file, drafts included. Same permission as the legal pages; rows are
 * read through RLS. The fonts are added to the deployment by outputFileTracingIncludes in next.config.ts.
 */

export const maxDuration = 60;

const fontFolder = join(process.cwd(), "node_modules/pdfmake/fonts/Roboto");
pdfmake.setFonts({
  Roboto: {
    normal: join(fontFolder, "Roboto-Regular.ttf"),
    bold: join(fontFolder, "Roboto-Medium.ttf"),
    italics: join(fontFolder, "Roboto-Italic.ttf"),
    bolditalics: join(fontFolder, "Roboto-MediumItalic.ttf"),
  },
});
// The library may open the four fonts above and nothing else: no other file, no address on the network.
pdfmake.setLocalAccessPolicy((path) => path.startsWith(fontFolder));
pdfmake.setUrlAccessPolicy(() => false);

const plain = (message: string, status: number) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });

const notices: Record<LegalVersionState, string | undefined> = {
  draft: "Đây là bản nháp, chưa được xuất bản và chưa có hiệu lực.",
  scheduled: "Phiên bản này đã xuất bản nhưng chưa đến ngày có hiệu lực.",
  current: undefined,
  superseded: "Phiên bản này đã được thay thế bằng phiên bản mới hơn.",
};

async function handle(_request: Request, { params }: { params: Promise<{ type: string; version: string }> }) {
  const route = await params;
  const type = legalTypeFromSlug(route.type);
  if (!type || !/^(nhap|[1-9]\d{0,5})$/.test(route.version)) return plain("Không tìm thấy văn bản.", 404);

  const supabase = await createClient();
  const auth = await invoiceExportAuthStatus(supabase, "content.manage");
  if (auth !== 200) return plain(auth === 401 ? "Bạn cần đăng nhập lại." : auth === 403 ? "Bạn không có quyền xuất văn bản này." : "Chưa xuất được PDF. Hãy thử lại.", auth);
  const session = await liveSessionStatus(supabase);
  if (session === "expired") return plain("Phiên làm việc đã hết hạn.", 401);
  if (session !== "active") return plain("Chưa thể xác minh phiên làm việc.", 503);

  const result = await getAdminLegalDocument(supabase, type);
  if (result.error) return plain("Chưa tải được văn bản. Hãy thử lại.", 500);
  const draft = route.version === "nhap";
  const version = result.data?.versions.find((row) => draft ? row.status === "draft" : row.version_number === Number(route.version));
  if (!result.data || !version) return plain("Không tìm thấy văn bản.", 404);
  const [loaded, platform] = await Promise.all([getAdminLegalVersion(supabase, version.id), getPlatformSettings()]);
  if (!loaded.data?.content) return plain(`Chưa mở được nội dung. ${loaded.data?.contentError ?? "Hãy thử lại."}`, 500);

  const { document } = result.data;
  const label = draft ? "Bản nháp" : `Phiên bản ${version.version_number}`;
  const title = version.title || document.title;
  const notice = [notices[version.state], document.status === "archived" ? "Văn bản này đã được lưu trữ và không còn áp dụng." : undefined].filter(Boolean).join(" ");
  const pdf = await pdfmake.createPdf(legalPdfDefinition({
    title,
    status: draft ? `Bản nháp, sửa lần cuối ${legalDateTime(version.updated_at)}` : `${label}, hiệu lực từ ${legalDateTime(version.effective_at)}`,
    notice: notice || undefined,
    watermark: draft ? "BẢN NHÁP" : undefined,
    footer: `${title}, ${label.toLowerCase()}. Xuất lúc ${legalDateTime(new Date().toISOString())}`,
    platformName: (platform.settings ?? defaultPlatformSettings).platform_name,
    siteUrl: process.env.NEXT_PUBLIC_APP_URL?.trim() ?? "",
    content: loaded.data.content,
  })).getBuffer();

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${document.slug}-${draft ? "ban-nhap" : `phien-ban-${version.version_number}`}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const GET = monitorRoute("/admin/legal/[type]/phien-ban/[version]/pdf", "GET", handle);
