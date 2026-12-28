import type { Metadata } from "next";
import Link from "next/link";
import Toast from "@/components/ui/toast";
import { expenseCategories, financeReceiptBucket, isExpenseCategory, readPeriod, vietnamDay } from "@/lib/finance";
import { financeErrorText, financeFailure, requireFinancePage } from "../finance-data";
import { FinanceHeader, FinanceNotice, Money, Pager, PeriodFilter, ownerOnlyNotice } from "../finance-ui";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import StatCard from "@/components/ui/stat-card";
import { deleteExpense } from "./actions";
import AddExpenseButton, { EditExpenseButton, OpenExpenseDialog } from "./expense-dialog";

export const metadata: Metadata = { title: "Chi phí | GrowDesk" };

const pageSize = 20;
const messages: Record<string, { text: string; tone: "success" | "error" }> = {
  saved: { text: "Đã thêm khoản chi.", tone: "success" },
  updated: { text: "Đã lưu thay đổi.", tone: "success" },
  deleted: { text: "Đã xóa khoản chi.", tone: "success" },
  "delete-failed": { text: "Chưa xóa được khoản chi. Hãy thử lại.", tone: "error" },
  forbidden: { text: "Chỉ chủ quán được sửa chi phí.", tone: "error" },
};
const dayFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

type Search = { add?: string; period?: string; from?: string; to?: string; category?: string; q?: string; page?: string; message?: string };
type ExpenseRow = { id: string; title: string; amount_vnd: number; category: string; spent_on: string; note: string; receipt_path: string | null; created_at: string; created_by_name: string | null };
type ExpenseList = { total: number; amount: number; categories: { category: string; amount: number; count: number }[]; rows: ExpenseRow[] };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireFinancePage();
  if (access.status !== "ok") return <FinanceNotice {...ownerOnlyNotice} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const period = readPeriod({ period: query.period ?? "this_month", from: query.from, to: query.to }, new Date());
  const category = isExpenseCategory(query.category) ? query.category : "";
  const search = String(query.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const notice = messages[query.message ?? ""];

  const filters = { period: period.preset, ...(period.preset === "custom" ? { from: period.from, to: period.to } : {}), category, q: search };
  const href = (changes: Record<string, string | number>) => {
    const params = new URLSearchParams(Object.entries({ ...filters, ...changes }).filter(([key, value]) => value !== "" && !(key === "page" && Number(value) === 1)).map(([key, value]) => [key, String(value)]));
    return `/dashboard/finance/expenses?${params.toString()}`;
  };
  const current = href({ page });

  const add = <AddExpenseButton storeId={store.id} today={vietnamDay(new Date())} openAtStart={query.add === "1"} />;
  const header = <FinanceHeader title="Chi phí vận hành" active="/dashboard/finance/expenses" period={period} actions={add}
    description="Các khoản chi của quán: nguyên liệu, lương, mặt bằng, điện nước… Được trừ vào lợi nhuận ròng theo ngày phát sinh." />;

  const { data, error } = await supabase.rpc("finance_expenses", {
    p_store: store.id, p_from: period.from, p_to: period.to, p_category: category || null, p_search: search,
    p_limit: pageSize, p_offset: (page - 1) * pageSize,
  });
  if (error || !data) {
    return <main className="admin-content ui-page fi-page">{header}<p className="ui-alert ui-alert-danger" role="alert">{financeErrorText[financeFailure(error)]}</p></main>;
  }
  const list = data as ExpenseList;
  const pages = Math.max(1, Math.ceil(Number(list.total) / pageSize));
  const receipts = list.rows.filter((row) => row.receipt_path).map((row) => row.receipt_path!) ;
  const signed = receipts.length ? (await supabase.storage.from(financeReceiptBucket).createSignedUrls(receipts, 600)).data ?? [] : [];
  const receiptUrl = new Map(signed.filter((item) => item.signedUrl && item.path).map((item) => [item.path!, item.signedUrl]));
  const filtered = Boolean(category || search);

  return (
    <main className="admin-content ui-page fi-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <PeriodFilter period={period} action="/dashboard/finance/expenses" hidden={{ category, q: search }} />

      <section className="ui-stats" aria-label="Thống kê chi phí">
        <StatCard isKey label={`Tổng chi phí${filtered ? " (theo bộ lọc)" : ""}`} value={<Money value={Number(list.amount)} />} note={`${Number(list.total).toLocaleString("vi-VN")} khoản chi`} />
        {list.categories.slice(0, 3).map((row) => (
          <StatCard key={row.category} label={isExpenseCategory(row.category) ? expenseCategories[row.category] : row.category} value={<Money value={Number(row.amount)} />}
            note={`${Number(row.count)} khoản · ${Number(list.amount) > 0 ? Math.round(Number(row.amount) * 100 / Number(list.amount)) : 0}%`} />
        ))}
      </section>

      <section className="ui-card" aria-label="Danh sách chi phí">
        <form className="fi-tools" method="get" role="search">
          <input type="hidden" name="period" value={period.preset} />
          {period.preset === "custom" && <><input type="hidden" name="from" value={period.from} /><input type="hidden" name="to" value={period.to} /></>}
          <label className="fi-search"><span className="sr-only">Tìm khoản chi</span>
            <input className="ui-input" name="q" defaultValue={search} maxLength={100} placeholder="Tìm theo tên hoặc ghi chú" autoComplete="off" /></label>
          <label className="ui-field"><span>Danh mục</span>
            <select className="ui-select" name="category" defaultValue={category}>
              <option value="">Tất cả danh mục</option>
              {Object.entries(expenseCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          <button type="submit" className="ui-btn">Lọc</button>
          {filtered && <Link className="ui-link" href={href({ category: "", q: "", page: 1 })}>Xóa bộ lọc</Link>}
        </form>

        {list.rows.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Ngày</th><th>Khoản chi</th><th>Danh mục</th><th className="ui-num">Số tiền</th><th>Hóa đơn</th><th>Người ghi</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>{list.rows.map((row) => (
              <tr key={row.id}>
                <td className="is-nowrap">{dayFormat.format(new Date(`${row.spent_on}T00:00:00Z`))}</td>
                <td><b>{row.title}</b>{row.note && <small>{row.note}</small>}</td>
                <td><span className="ui-badge">{isExpenseCategory(row.category) ? expenseCategories[row.category] : row.category}</span></td>
                <td className="ui-num"><Money value={Number(row.amount_vnd)} /></td>
                <td>{row.receipt_path ? (receiptUrl.get(row.receipt_path)
                  ? <a className="ui-link" href={receiptUrl.get(row.receipt_path) ?? undefined} target="_blank" rel="noreferrer">Xem</a> : <small>Không mở được</small>) : <small>—</small>}</td>
                <td><small>{row.created_by_name ?? "—"}<br />{new Date(row.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}</small></td>
                <td><div className="fi-row-actions">
                  <EditExpenseButton storeId={store.id} initial={{
                    id: row.id, title: row.title, amount: Number(row.amount_vnd), category: row.category, spentOn: row.spent_on, note: row.note,
                    receiptPath: row.receipt_path, receiptUrl: row.receipt_path ? receiptUrl.get(row.receipt_path) ?? null : null,
                  }} />
                  <form action={deleteExpense}>
                    <input type="hidden" name="id" value={row.id} />
                    <input type="hidden" name="back" value={current} />
                    <ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-danger-quiet" danger message={`Xóa khoản chi "${row.title}"? Lợi nhuận ròng sẽ được tính lại.`}>Xóa</ConfirmSubmit>
                  </form>
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="ui-empty">
            <b>{filtered ? "Không có khoản chi nào khớp bộ lọc" : "Chưa có khoản chi nào trong kỳ"}</b>
            <p>{filtered ? "Hãy đổi từ khóa, danh mục hoặc khoảng thời gian." : "Ghi các khoản chi của quán để biết lợi nhuận ròng thật sự."}</p>
            {!filtered && <OpenExpenseDialog />}
          </div>
        )}
        <Pager page={page} pages={pages} total={Number(list.total)} unit="khoản chi" href={(target) => href({ page: target })} />
      </section>
      <p className="ui-note">Chi phí định kỳ (tiền thuê, lương) hãy ghi mỗi kỳ một lần vào ngày phát sinh. Tính năng tự lặp lại chi phí định kỳ sẽ có ở giai đoạn sau.</p>
    </main>
  );
}
