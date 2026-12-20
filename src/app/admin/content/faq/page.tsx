import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { loadServicePlans } from "@/lib/merchant-plans";
import { trialDaysToken, type PlatformFaq } from "@/lib/platform-content";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { deleteFaq, moveFaq, saveFaq } from "./actions";
import "../content.css";
import Toast from "@/components/ui/toast";

export const metadata = { title: "Quản lý FAQ | Quản trị" };

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const messages: Record<string, string> = {
  created: "Đã thêm câu hỏi.", updated: "Đã lưu câu hỏi.", moved: "Đã đổi thứ tự.", deleted: "Đã xóa câu hỏi.",
  invalid: "Thông tin chưa hợp lệ. Câu hỏi cần 3–300 ký tự, câu trả lời 1–2000 ký tự.",
  failed: "Chưa lưu được. Kiểm tra quyền và cơ sở dữ liệu rồi thử lại.",
};
const successMessages = ["created", "updated", "moved", "deleted"];

function FaqForm({ faq }: { faq?: PlatformFaq }) {
  return <form className="content-form" action={saveFaq}>
    {faq && <input type="hidden" name="id" value={faq.id} />}
    <label>Câu hỏi<input name="question" required minLength={3} maxLength={300} defaultValue={faq?.question} placeholder="Ví dụ: Tôi có cần máy in hóa đơn không?" /></label>
    <label>Câu trả lời<textarea name="answer" required maxLength={2000} rows={faq ? 4 : 5} defaultValue={faq?.answer} placeholder="Trả lời ngắn gọn, dùng từ chủ quán hay dùng." /></label>
    <label className="content-check"><input type="checkbox" name="is_published" defaultChecked={faq?.is_published ?? true} /> Hiện trên trang chủ</label>
    <button type="submit" className="content-primary">{faq ? "Lưu thay đổi" : "Thêm câu hỏi"}</button>
  </form>;
}

export default async function AdminFaqPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const [result, catalog] = await Promise.all([
    supabase.from("platform_faqs").select("id, question, answer, sort_order, is_published, updated_at").order("sort_order").order("created_at").order("id"),
    loadServicePlans(supabase, { onSale: true }),
  ]);
  const faqs = (result.data ?? []) as PlatformFaq[];
  const trialDays = Math.max(0, ...catalog.plans.map((plan) => plan.trial_days));
  const shown = faqs.filter((faq) => faq.is_published).length;
  const message = query.message ? messages[query.message] : undefined;

  return <main className="admin-content content-page">
    <header className="content-heading">
      <span className="content-heading-icon"><SidebarIcon name="pages" /></span>
      <div><div className="dashboard-kicker">QUẢN LÝ NỘI DUNG</div><h1 className="admin-page-title">Câu hỏi thường gặp</h1>
        <p>Các câu hỏi ở cuối trang chủ. Lưu là trang chủ đổi ngay, không cần triển khai lại.</p></div>
      <Link className="content-secondary" href="/#cau-hoi" target="_blank">Xem trang chủ ↗</Link>
    </header>
    {message && <Toast message={message} variant={successMessages.includes(query.message ?? "") ? "success" : "error"} />}
    {result.error && <p className="admin-error" role="alert">Không tải được câu hỏi. Cần chạy migration 202612090003_platform_content.sql.</p>}

    {!result.error && <div className="content-workspace">
      <section className="content-card" aria-labelledby="faq-list-title">
        <div className="content-card-heading"><h2 id="faq-list-title">Danh sách câu hỏi</h2><span>{shown}/{faqs.length} đang hiện trên trang chủ</span></div>
        {faqs.length ? <ol className="content-faq-list">{faqs.map((faq, index) => <li key={faq.id} id={`faq-${faq.id}`} className="content-faq-row" data-hidden={faq.is_published ? undefined : "true"}>
          <div className="content-faq-order">
            <span>{index + 1}</span>
            <form action={moveFaq}><input type="hidden" name="id" value={faq.id} /><input type="hidden" name="direction" value="up" />
              <button type="submit" disabled={index === 0} aria-label={`Đưa "${faq.question}" lên trên`}><SidebarIcon name="arrowUp" /></button></form>
            <form action={moveFaq}><input type="hidden" name="id" value={faq.id} /><input type="hidden" name="direction" value="down" />
              <button type="submit" disabled={index === faqs.length - 1} aria-label={`Đưa "${faq.question}" xuống dưới`}><SidebarIcon name="arrowDown" /></button></form>
          </div>
          <div className="content-faq-body">
            <div className="content-faq-title"><h3>{faq.question}</h3><span className="content-badge" data-state={faq.is_published ? "on" : "off"}>{faq.is_published ? "Đang hiện" : "Đang ẩn"}</span></div>
            <p>{faq.answer}</p>
            {faq.answer.includes(trialDaysToken) && <small className="content-note">{trialDays > 0 ? `Trang chủ đang hiện: ${trialDays} ngày.` : "Không gói nào đang bán có dùng thử, nên câu này đang tự ẩn khỏi trang chủ."}</small>}
            <small className="content-meta">Sửa lần cuối {dateFormat.format(new Date(faq.updated_at))}</small>
            <details className="content-edit"><summary>Sửa</summary><FaqForm faq={faq} /></details>
            <details className="content-delete"><summary>Xóa</summary><form action={deleteFaq}><input type="hidden" name="id" value={faq.id} />
              <label><input type="checkbox" name="confirm_delete" value="yes" required /> Xóa hẳn câu hỏi này (muốn giữ lại thì bỏ chọn &ldquo;Hiện trên trang chủ&rdquo;)</label>
              <button type="submit">Xác nhận xóa</button></form></details>
          </div>
        </li>)}</ol> : <p className="content-empty">Chưa có câu hỏi nào. Trang chủ đang ẩn mục Câu hỏi thường gặp.</p>}
      </section>

      <aside className="content-card content-side" aria-labelledby="faq-add-title">
        <h2 id="faq-add-title">Thêm câu hỏi</h2>
        <p>Câu mới nằm cuối danh sách; dùng mũi tên để đổi vị trí.</p>
        <FaqForm />
        <div className="content-tip">
          <b>Số ngày dùng thử tự động</b>
          <p>Viết <code>{trialDaysToken}</code> trong câu trả lời, trang chủ sẽ thay bằng số ngày dùng thử dài nhất của các gói đang bán{trialDays > 0 ? ` (hiện là ${trialDays} ngày)` : ""}. Khi đổi gói không cần sửa lại FAQ.</p>
        </div>
      </aside>
    </div>}
  </main>;
}
