import type { TableSheet } from "./xlsx.ts";
import { bankShortName, maskedAccount } from "./refund-account.ts";

/** One row of store_refunds (202612260006). */
export type RefundRow = {
  kind: "cancelled" | "partial";
  row_id: string;
  order_id: string;
  public_code: string;
  customer_name: string | null;
  customer_phone: string | null;
  order_status: string;
  total_vnd: number;
  amount_vnd: number;
  happened_at: string;
  recorded_by_name: string | null;
  reference: string | null;
  note: string | null;
  /** Refund account the guest gave (202612270001); the full number only to the owner while due. */
  account_holder?: string | null;
  account_bank_code?: string | null;
  account_number?: string | null;
  account_last4?: string | null;
  /** Photo of the refund transfer (202612270002); null for refunds recorded before it was required. */
  receipt_path?: string | null;
  total_count: number;
  total_amount_vnd: number;
};

export type RefundTab = "due" | "done";
export type RefundFilters = { tab: RefundTab; from: string; to: string; page: number; error: string | null };

export const refundPageSize = 50;
export const maxRefundExport = 5000;
const maxRangeDays = 366;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

/** Today in Vietnam (UTC+7, no daylight saving) as YYYY-MM-DD. */
export function vietnamToday(now = Date.now()) {
  return new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
}

function validDate(value: string) {
  if (!datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * The filters of the refund page from the URL. "Cần hoàn tiền" lists every refund still due, so it
 * has no dates; "Đã hoàn tiền" defaults to this month (Vietnam time) and allows up to a year.
 */
export function readRefundFilters(query: Record<string, string | string[] | undefined>, now = Date.now()): RefundFilters {
  const text = (key: string) => {
    const value = query[key];
    return (Array.isArray(value) ? value[0] : value ?? "").trim();
  };
  const tab: RefundTab = text("tab") === "done" ? "done" : "due";
  const today = vietnamToday(now);
  const rawPage = Number(text("page") || 1);
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 10_000 ? rawPage : 1;
  let from = text("from") || `${today.slice(0, 8)}01`;
  let to = text("to") || today;
  let error: string | null = null;
  if (!validDate(from) || !validDate(to)) {
    error = "Ngày không hợp lệ. Hãy chọn lại khoảng ngày.";
    from = `${today.slice(0, 8)}01`;
    to = today;
  } else if (from > to) {
    error = "Ngày bắt đầu phải trước ngày kết thúc.";
  } else if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 >= maxRangeDays) {
    error = "Chỉ xem được tối đa 1 năm một lần. Hãy thu hẹp khoảng ngày.";
  }
  return { tab, from, to, page, error };
}

/** "NGUYEN VAN A · Vietcombank · •••• 1234", or empty when the guest gave no account. */
export function refundAccountText(row: Pick<RefundRow, "account_holder" | "account_bank_code" | "account_last4">) {
  if (!row.account_holder || !row.account_bank_code || !row.account_last4) return "";
  return `${row.account_holder} · ${bankShortName(row.account_bank_code)} · ${maskedAccount(row.account_last4)}`;
}

/** Recorded refunds as an Excel sheet. */
export function refundsSheet(rows: readonly RefundRow[]): TableSheet {
  return {
    name: "Hoàn tiền", title: "Danh sách hoàn tiền",
    columns: [
      { label: "Thời gian ghi nhận", kind: "datetime" }, { label: "Mã đơn" }, { label: "Loại" }, { label: "Khách" }, { label: "Số điện thoại", kind: "center" },
      { label: "Tổng đơn", kind: "money" }, { label: "Đã hoàn", kind: "money" }, { label: "Tài khoản nhận" }, { label: "Mã giao dịch" }, { label: "Ghi chú hoặc lý do" },
      { label: "Người ghi" }, { label: "Ảnh biên lai", kind: "center" },
    ],
    rows: rows.map((row) => [
      row.happened_at, row.public_code, row.kind === "cancelled" ? "Đơn hủy, hoàn toàn bộ" : "Sau khi hoàn tất", row.customer_name, row.customer_phone,
      Number(row.total_vnd), Number(row.amount_vnd), refundAccountText(row), row.reference, row.note, row.recorded_by_name, row.receipt_path ? "Có" : "Không",
    ]),
    total: ["Tổng đã hoàn", "", "", "", "", "", rows.reduce((sum, row) => sum + Number(row.amount_vnd), 0), "", "", "", "", ""],
  };
}
