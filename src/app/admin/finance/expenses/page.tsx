import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import Money from "@/components/finance/money";
import PeriodFilter from "@/components/finance/period-filter";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import LinkPending from "@/components/ui/link-pending";
import Pager from "@/components/ui/pager";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import { formatVnd, readPeriod } from "@/lib/finance";
import { dueDay, isDue, expenseCategoryLabel, isPlatformExpenseCategory, monthName, platformExpenseCategories, platformPeriodPresets, platformReceiptBucket, type RecurringExpense } from "@/lib/platform-finance";
import FormDialog from "../../form-dialog";
import { financeErrorText, requireFinance } from "../finance-data";
import { changeRecurringExpense, voidPlatformExpense } from "./actions";
import ExpenseDialog from "./expense-dialog";
import "../../admin-list.css";
import "@/components/finance/finance.css";
import "../finance.css";

export const metadata: Metadata = { title: "Chi phí vận hành | Quản trị" };
export const instant = false;

const pageSize = 20;
const messages: Record<string, { text: string; variant: "success" | "error" }> = {
  voided: { text: "Đã hủy khoản chi.", variant: "success" },
  skipped: { text: "Đã bỏ qua tháng này.", variant: "success" },
  stopped: { text: "Đã ngừng nhắc khoản chi hằng tháng.", variant: "success" },
  "void-invalid": { text: "Lý do hủy cần từ 3 đến 300 ký tự.", variant: "error" },
  failed: { text: "Chưa thực hiện được. Hãy tải lại trang và thử lại.", variant: "error" },
};
const dayFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const dayText = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));
const timeText = (at: string) => new Date(at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });

type ExpenseRow = {
  id: string; title: string; category: string; amount_vnd: number; spent_on: string; note: string; receipt_path: string | null; recurring_month: string | null;
  created_at: string; created_by_name: string | null; voided_at: string | null; void_reason: string | null; voided_by_name: string | null;
};
type Search = { period?: string; from?: string; to?: string; category?: string; q?: string; page?: string; status?: string; message?: string };

export default async function PlatformExpensesPage({ searchParams }: { searchParams: Promise<Search> }) {
  await connection();
  const [{ supabase, canManage }, query] = await Promise.all([requireFinance(), searchParams]);
  const period = readPeriod(query, new Date(), "this_month");
  const category = isPlatformExpenseCategory(query.category) ? query.category : "";
  const search = String(query.q ?? "").trim().slice(0, 100);
  const voided = query.status === "voided";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const message = query.message && Object.hasOwn(messages, query.message) ? messages[query.message] : undefined;
  const filters = { period: period.preset, ...(period.preset === "custom" ? { from: period.from, to: period.to } : {}), category, q: search, status: voided ? "voided" : "" };
  const href = (changes: Record<string, string | number>) => {
    const params = new URLSearchParams(Object.entries({ ...filters, ...changes }).filter(([key, value]) => value !== "" && !(key === "page" && Number(value) === 1)).map(([key, value]) => [key, String(value)]));
    return `/admin/finance/expenses?${params}`;
  };
  const back = <input type="hidden" name="back" value={href({ page })} />;

  const [result, recurringResult] = await Promise.all([
    supabase.rpc("platform_finance_expenses", { p_from: period.from, p_to: period.to, p_category: category || null, p_search: search, p_voided: voided, p_limit: pageSize, p_offset: (page - 1) * pageSize }),
    supabase.rpc("platform_finance_recurring"),
  ]);
  const list = result.error ? null : result.data as { total: number; amount: number; rows: ExpenseRow[] };
  const recurring = (recurringResult.data ?? []) as RecurringExpense[];
  const due = recurring.flatMap((item) => item.due.map((month) => ({ item, month }))).sort((a, b) => a.month.localeCompare(b.month));
  const paths = (list?.rows ?? []).flatMap((row) => row.receipt_path ? [row.receipt_path] : []);
  const signed = paths.length ? (await supabase.storage.from(platformReceiptBucket).createSignedUrls(paths, 600)).data ?? [] : [];
  const receiptUrl = new Map(signed.flatMap((item) => item.signedUrl && item.path ? [[item.path, item.signedUrl] as const] : []));
  const filtered = Boolean(category || search);
  const add = canManage && <ExpenseDialog today={period.today} trigger={<><SidebarIcon name="plus" />Ghi khoản chi</>} triggerClassName="ui-btn ui-btn-primary" title="Ghi khoản chi"
    note="Khoản chi được trừ vào lợi nhuận của ngày chi." done="Đã ghi khoản chi."
    initial={{ id: null, title: "", amount: null, category: "", spentOn: period.today, note: "", receiptPath: null, receiptUrl: null }} />;

  return (
    <main className="admin-content ui-page fi-page">
      <header className="ui-page-head">
        <div><h1>Chi phí vận hành</h1><p className="ui-page-meta">Các khoản GrowDesk đã chi: máy chủ, SMS, lương, quảng cáo. Khoản đã ghi chỉ hủy được kèm lý do, không xóa.</p></div>
        <div className="ui-page-actions">{add}</div>
      </header>
      <Toast message={message?.text} variant={message?.variant} />

      {due.length > 0 && <section className="ui-card" id="cho-ghi" aria-labelledby="af-due">
        <div className="ui-card-head"><div><h2 id="af-due">Khoản hằng tháng chờ ghi</h2><p>Kiểm tra số tiền thực trả rồi ghi, hoặc bỏ qua nếu tháng đó không phát sinh.</p></div></div>
        <ul className="af-due">{due.map(({ item, month }) => <li key={`${item.id}-${month}`}>
          <div><b>{item.title}</b><small>Tháng {monthName(month)}, thường chi ngày {item.day_of_month}{isDue(month, item.day_of_month, period.today) ? "" : " (chưa tới ngày)"}</small></div>
          <Money value={Number(item.amount_vnd)} />
          {canManage && <div className="af-actions">
            <form action={changeRecurringExpense}>{back}<input type="hidden" name="id" value={item.id} /><input type="hidden" name="month" value={month} /><input type="hidden" name="title" value={item.title} />
              <ConfirmSubmit className="ui-btn ui-btn-sm" confirmLabel="Bỏ qua tháng này" message={`Bỏ qua "${item.title}" của tháng ${monthName(month)}? Tháng sau vẫn nhắc như thường.`}>Bỏ qua</ConfirmSubmit></form>
            <ExpenseDialog today={period.today} trigger="Ghi" triggerClassName="ui-btn ui-btn-sm ui-btn-primary" title={`Ghi cho tháng ${monthName(month)}`} note="Số tiền lấy theo lần ghi gần nhất. Hãy sửa nếu tháng này khác." done="Đã ghi khoản chi."
              initial={{ id: null, title: item.title, amount: Number(item.amount_vnd), category: item.category, spentOn: dueDay(month, item.day_of_month, period.today), note: "", receiptPath: null, receiptUrl: null, recurring: { id: item.id, month } }} />
          </div>}
        </li>)}</ul>
      </section>}

      <PeriodFilter period={period} action="/admin/finance/expenses" presets={platformPeriodPresets} hidden={{ category, q: search, status: voided ? "voided" : "" }} />
      <section className="ui-card" aria-labelledby="af-list">
        <div className="ui-card-head"><div><h2 id="af-list">Các khoản chi</h2>{list && <p>{Number(list.total).toLocaleString("vi-VN")} khoản, tổng {formatVnd(Number(list.amount))}{voided ? " đã hủy, không tính vào lợi nhuận" : ""}</p>}</div>
          <nav className="ui-segmented" aria-label="Trạng thái khoản chi">
            <Link href={href({ status: "", page: 1 })} aria-current={!voided ? "true" : undefined}>Đang tính<LinkPending /></Link>
            <Link href={href({ status: "voided", page: 1 })} aria-current={voided ? "true" : undefined}>Đã hủy<LinkPending /></Link>
          </nav></div>
        <form className="al-tools al-tools-first" action="/admin/finance/expenses" role="search">
          {Object.entries(filters).filter(([key, value]) => value && key !== "category" && key !== "q").map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
          <label className="ui-field al-search">Tìm khoản chi<input className="ui-input" name="q" type="search" defaultValue={search} maxLength={100} placeholder="Tên hoặc ghi chú" /></label>
          <label className="ui-field">Danh mục<select className="ui-select" name="category" defaultValue={category}>
            <option value="">Tất cả danh mục</option>
            {Object.entries(platformExpenseCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <button className="ui-btn" type="submit">Lọc</button>
          {filtered && <Link className="ui-link" href={href({ category: "", q: "", page: 1 })}>Xóa bộ lọc</Link>}
        </form>
        {!list ? <p className="ui-alert ui-alert-danger" role="alert">{financeErrorText(result.error)}</p>
          : !list.rows.length ? <div className="ui-empty"><b>{filtered ? "Không có khoản chi khớp bộ lọc" : voided ? "Không có khoản chi nào bị hủy trong kỳ" : "Chưa ghi khoản chi nào trong kỳ"}</b>
            <p>{filtered ? "Thử từ khóa hoặc danh mục khác." : voided ? "Khoản đã hủy sẽ nằm ở đây kèm lý do." : "Ghi các khoản đã chi để biết GrowDesk đang lãi hay lỗ."}</p></div>
          : <div className="ui-table-wrap al-wrap"><table className="ui-table">
            <thead><tr><th scope="col">Ngày chi</th><th scope="col">Khoản chi</th><th scope="col">Danh mục</th><th scope="col" className="ui-num">Số tiền</th><th scope="col">Hóa đơn</th><th scope="col">{voided ? "Hủy bởi" : "Người ghi"}</th>{!voided && canManage && <th scope="col"><span className="sr-only">Thao tác</span></th>}</tr></thead>
            <tbody>{list.rows.map((row) => <tr key={row.id}>
              <td className="al-nowrap">{dayText(row.spent_on)}</td>
              <td><b>{row.title}</b>{row.recurring_month && <small>Hằng tháng, ghi cho {monthName(row.recurring_month)}</small>}{row.note && <small>{row.note}</small>}{row.void_reason && <small>Lý do hủy: {row.void_reason}</small>}</td>
              <td>{expenseCategoryLabel(row.category)}</td>
              <td className="ui-num"><Money value={Number(row.amount_vnd)} /></td>
              <td>{row.receipt_path ? receiptUrl.has(row.receipt_path) ? <a className="ui-link" href={receiptUrl.get(row.receipt_path)} target="_blank" rel="noreferrer">Xem</a> : "Không mở được" : <span className="al-muted">Không có</span>}</td>
              <td>{(voided ? row.voided_by_name : row.created_by_name) || "Quản trị viên"}<small>{timeText(voided ? row.voided_at! : row.created_at)}</small></td>
              {!voided && canManage && <td className="al-end"><div className="af-actions">
                <ExpenseDialog today={period.today} trigger="Sửa" triggerClassName="ui-btn ui-btn-sm" title="Sửa khoản chi" note="Giá trị cũ được giữ trong nhật ký thay đổi dữ liệu." done="Đã lưu thay đổi."
                  initial={{ id: row.id, title: row.title, amount: Number(row.amount_vnd), category: row.category, spentOn: row.spent_on, note: row.note, receiptPath: row.receipt_path, receiptUrl: row.receipt_path ? receiptUrl.get(row.receipt_path) ?? null : null }} />
                <FormDialog trigger="Hủy" triggerClassName="ui-btn ui-btn-sm ui-btn-danger-quiet" label={`Hủy khoản chi ${row.title}`} title="Hủy khoản chi" note={`${row.title}, ${formatVnd(Number(row.amount_vnd))}`}>
                  <form action={voidPlatformExpense}>
                    {back}<input type="hidden" name="id" value={row.id} /><input type="hidden" name="title" value={row.title} />
                    <div className="ui-dialog-body"><label className="ui-field">Lý do hủy<textarea className="ui-textarea" name="reason" required minLength={3} maxLength={300} rows={3} placeholder="Ví dụ: ghi trùng" /></label>
                      <p className="ui-note">Khoản đã hủy không còn trừ vào lợi nhuận và không khôi phục được. Nếu hủy nhầm, hãy ghi lại khoản mới.</p></div>
                    <div className="ui-dialog-actions"><button className="ui-btn ui-btn-danger" type="submit">Hủy khoản chi</button></div>
                  </form>
                </FormDialog>
              </div></td>}
            </tr>)}</tbody>
          </table></div>}
        {list && <Pager page={page} pages={Math.max(1, Math.ceil(Number(list.total) / pageSize))} total={Number(list.total)} unit="khoản chi" href={(target) => href({ page: target })} />}
      </section>

      {recurring.length > 0 && <section className="ui-card" aria-labelledby="af-recurring">
        <div className="ui-card-head"><div><h2 id="af-recurring">Đang nhắc hằng tháng</h2><p>Muốn thêm, hãy ghi một khoản chi và chọn “Nhắc ghi lại mỗi tháng”.</p></div></div>
        <ul className="af-due">{recurring.map((item) => <li key={item.id}>
          <div><b>{item.title}</b><small>{expenseCategoryLabel(item.category)}, ngày {item.day_of_month} hằng tháng</small></div>
          <Money value={Number(item.amount_vnd)} />
          {canManage && <form action={changeRecurringExpense}>{back}<input type="hidden" name="id" value={item.id} /><input type="hidden" name="title" value={item.title} />
            <ConfirmSubmit className="ui-btn ui-btn-sm" confirmLabel="Ngừng nhắc" message={`Ngừng nhắc "${item.title}"? Các khoản đã ghi vẫn giữ nguyên.`}>Ngừng nhắc</ConfirmSubmit></form>}
        </li>)}</ul>
      </section>}
    </main>
  );
}
