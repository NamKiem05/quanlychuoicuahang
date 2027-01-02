// Customers of a food store (/dashboard/customers, migration 202612060010). Only a type import: unit tests load it.
import type { TableSheet } from "./xlsx.ts";

export const customerSegments = { all: "Tất cả", new: "Khách mới", loyal: "Khách quen", lapsed: "Lâu không quay lại" } as const;
export const customerSegmentHints: Record<CustomerSegment, string> = {
  all: "Mọi khách đã đặt đơn online",
  new: "Đơn đầu tiên trong 30 ngày qua",
  loyal: "Từ 3 đơn trở lên",
  lapsed: "Hơn 30 ngày chưa đặt lại",
};
export const customerSorts = { spent: "Chi tiêu nhiều nhất", orders: "Nhiều đơn nhất", recent: "Đặt gần nhất", name: "Tên A → Z" } as const;
export type CustomerSegment = keyof typeof customerSegments;
export type CustomerSort = keyof typeof customerSorts;
export const customersPageSize = 50;
export const maxCustomersExport = 10000;

export type CustomerRow = {
  key: string; name: string; phone: string; email: string | null; orders: number; spent: number; delivery_orders: number;
  first_at: string; last_at: string; has_account: boolean; is_new: boolean; is_loyal: boolean; is_lapsed: boolean;
};
export type CustomerList = {
  summary: { customers: number; returning: number; new: number; spent: number };
  segments: Record<CustomerSegment, number>;
  total: number;
  rows: CustomerRow[];
};

/** Same as public.store_customer_key(): digits only, 84xxxxxxxxx → 0xxxxxxxxx. */
export function customerKey(phone: string | null | undefined) {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.startsWith("84") && digits.length === 11 ? `0${digits.slice(2)}` : digits;
}

export const isCustomerKey = (value: unknown): value is string => typeof value === "string" && /^\d{8,15}$/.test(value);

/** Search, group, sort and page of the list, from the URL; anything unknown falls back to the default. */
export function readCustomerFilters(params: { q?: unknown; segment?: unknown; sort?: unknown; page?: unknown }) {
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const segment: CustomerSegment = typeof params.segment === "string" && Object.hasOwn(customerSegments, params.segment) ? params.segment as CustomerSegment : "all";
  const sort: CustomerSort = typeof params.sort === "string" && Object.hasOwn(customerSorts, params.sort) ? params.sort as CustomerSort : "spent";
  const pageNumber = typeof params.page === "string" && /^\d{1,4}$/.test(params.page) ? Math.max(1, Number(params.page)) : 1;
  return { q, segment, sort, page: pageNumber };
}

/** The query string of the list for these filters (defaults left out). */
export function customerQuery(filters: { q: string; segment: CustomerSegment; sort: CustomerSort; page?: number }) {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.segment !== "all") params.set("segment", filters.segment);
  if (filters.sort !== "spent") params.set("sort", filters.sort);
  if (filters.page && filters.page > 1) params.set("page", String(filters.page));
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** A CSV cell: quoted, and a leading = + - @ is neutralised so a spreadsheet does not run it as a formula. */
export function csvCell(value: unknown) {
  let text = String(value ?? "");
  if (/^\s*[=+\-@\t\r]/u.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** The customer list as an Excel sheet. */
export function customersSheet(rows: readonly CustomerRow[]): TableSheet {
  return {
    name: "Khách hàng", title: "Danh sách khách hàng",
    columns: [
      { label: "Tên khách" }, { label: "Số điện thoại", kind: "center" }, { label: "Email" }, { label: "Số đơn", kind: "number" }, { label: "Tổng chi", kind: "money" },
      { label: "Đơn giao tận nơi", kind: "number" }, { label: "Đơn đầu tiên", kind: "datetime" }, { label: "Đơn gần nhất", kind: "datetime" }, { label: "Nhóm" }, { label: "Có tài khoản", kind: "center" },
    ],
    rows: rows.map((row) => [
      row.name, row.phone, row.email, Number(row.orders), Number(row.spent), Number(row.delivery_orders), row.first_at, row.last_at,
      [row.is_new && "Khách mới", row.is_loyal && "Khách quen", row.is_lapsed && "Lâu không quay lại"].filter(Boolean).join(", "),
      row.has_account ? "Có" : "Không",
    ]),
  };
}
