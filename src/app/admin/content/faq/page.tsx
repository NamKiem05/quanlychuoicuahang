import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { loadServicePlans } from "@/lib/merchant-plans";
import { trialDaysToken, type PlatformFaq } from "@/lib/platform-content";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { deleteFaq, moveFaq, saveFaq } from "./actions";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import FormDialog from "../../form-dialog";
import "../../admin-list.css";
import "../site-content.css";
import Toast from "@/components/ui/toast";

export const metadata = { title: "Quản lý FAQ | Quản trị" };

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const messages: Record<string, string> = {
  created: "Đã thêm câu hỏi.", updated: "Đã lưu câu hỏi.", moved: "Đã đổi thứ tự.", deleted: "Đã xóa câu hỏi.",
  invalid: "Thông tin chưa hợp lệ. Câu hỏi cần 3–300 ký tự, câu trả lời 1–2000 ký tự.",
  failed: "Chưa lưu được. Kiểm tra quyền và cơ sở dữ liệu rồi thử lại.",
};
const successMessages = ["created", "updated", "moved", "deleted"];

function FaqForm({ faq, trialDays }: { faq?: PlatformFaq; trialDays: number }) {
  return <form action={saveFaq}>
    <div className="ui-dialog-body al-dialog-form">
      {faq && <input type="hidden" name="id" value={faq.id} />}
      <label className="ui-field"><span className="ui-required">Câu hỏi</span><input className="ui-input" name="question" required minLength={3} maxLength={300} defaultValue={faq?.question} placeholder="Ví dụ: Tôi có cần máy in hóa đơn không?" /></label>
      <label className="ui-field"><span className="ui-required">Câu trả lời</span><textarea className="ui-textarea" name="answer" required maxLength={2000} rows={7} defaultValue={faq?.answer} placeholder="Trả lời ngắn gọn, dùng từ chủ quán hay dùng." />
        <span className="ui-hint">Viết <span className="al-code">{trialDaysToken}</span> để trang chủ tự điền số ngày dùng thử dài nhất của các gói đang bán{trialDays > 0 ? ` (hiện là ${trialDays} ngày)` : ""}.</span></label>
      <label className="al-check"><input type="checkbox" name="is_published" defaultChecked={faq?.is_published ?? true} /><span>Hiện trên trang chủ</span></label>
    </div>
    <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary">{faq ? "Lưu thay đổi" : "Thêm câu hỏi"}</button></div>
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

  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div><h1>Câu hỏi thường gặp</h1><p className="ui-page-meta">Các câu hỏi ở cuối trang chủ. Lưu là trang chủ đổi ngay.</p></div>
      <div className="ui-page-actions">
        <Link className="ui-btn" href="/#cau-hoi" target="_blank">Xem trang chủ</Link>
        {!result.error && <FormDialog wide trigger={<><SidebarIcon name="plus" />Thêm câu hỏi</>} triggerClassName="ui-btn ui-btn-primary" title="Thêm câu hỏi" note="Câu mới nằm cuối danh sách, dùng mũi tên để đổi vị trí."><FaqForm key={faqs.length} trialDays={trialDays} /></FormDialog>}
      </div>
    </header>
    {message && <Toast message={message} variant={successMessages.includes(query.message ?? "") ? "success" : "error"} />}
    {result.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được câu hỏi. Cần chạy migration 202612090003_platform_content.sql.</p>
      : <section className="ui-card" aria-labelledby="faq-list-title">
        <div className="ui-card-head"><div><h2 id="faq-list-title">Danh sách câu hỏi</h2></div><span>{shown}/{faqs.length} đang hiện trên trang chủ</span></div>
        {faqs.length ? <ol className="sc-faqs">{faqs.map((faq, index) => <li key={faq.id} id={`faq-${faq.id}`} data-hidden={faq.is_published ? undefined : "true"}>
          <div className="sc-order">
            <span>{index + 1}</span>
            <form action={moveFaq}><input type="hidden" name="id" value={faq.id} /><input type="hidden" name="direction" value="up" />
              <button className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" type="submit" disabled={index === 0} aria-label={`Đưa "${faq.question}" lên trên`}><SidebarIcon name="arrowUp" /></button></form>
            <form action={moveFaq}><input type="hidden" name="id" value={faq.id} /><input type="hidden" name="direction" value="down" />
              <button className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" type="submit" disabled={index === faqs.length - 1} aria-label={`Đưa "${faq.question}" xuống dưới`}><SidebarIcon name="arrowDown" /></button></form>
          </div>
          <div>
            <h3>{faq.question}</h3>
            <p className="al-text">{faq.answer}</p>
            {faq.answer.includes(trialDaysToken) && <p className="ui-note">{trialDays > 0 ? `Trang chủ đang hiện: ${trialDays} ngày.` : "Không gói nào đang bán có dùng thử, nên câu này đang tự ẩn khỏi trang chủ."}</p>}
            <p className="ui-note">Sửa lần cuối {dateFormat.format(new Date(faq.updated_at))}</p>
          </div>
          <div className="sc-actions">
            <span className={`ui-badge${faq.is_published ? " ui-badge-success" : ""}`}>{faq.is_published ? "Đang hiện" : "Đang ẩn"}</span>
            <FormDialog wide trigger="Sửa" label={`Sửa câu "${faq.question}"`} triggerClassName="ui-btn ui-btn-sm" title="Sửa câu hỏi"><FaqForm key={faq.updated_at} faq={faq} trialDays={trialDays} /></FormDialog>
            <form action={deleteFaq}><input type="hidden" name="id" value={faq.id} /><input type="hidden" name="confirm_delete" value="yes" />
              <ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-danger-quiet" danger confirmLabel="Xóa câu hỏi" label={`Xóa câu "${faq.question}"`} message="Xóa hẳn câu hỏi này? Không lấy lại được. Muốn giữ lại thì bấm Sửa rồi bỏ chọn “Hiện trên trang chủ”.">Xóa</ConfirmSubmit></form>
          </div>
        </li>)}</ol> : <div className="ui-empty"><b>Chưa có câu hỏi nào</b><p>Trang chủ đang ẩn mục Câu hỏi thường gặp.</p></div>}
      </section>}
  </main>;
}
