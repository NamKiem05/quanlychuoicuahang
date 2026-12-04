// Filters of /admin/accounts, shared by the page and the server actions that redirect back to it.

export const accountStatusFilters = {
  active: "Đang hoạt động",
  suspended: "Đã khóa",
  unverified: "Chưa xác minh email",
} as const;

export const accountRoleFilters = {
  owner: "Chủ cửa hàng",
  staff: "Nhân viên cửa hàng",
  buyer: "Người mua",
} as const;

export const accountSorts = {
  newest: "Mới tạo nhất",
  oldest: "Cũ nhất",
  "recent-login": "Đăng nhập gần đây",
} as const;

export type AccountStatusFilter = keyof typeof accountStatusFilters;
export type AccountRoleFilter = keyof typeof accountRoleFilters;
export type AccountSort = keyof typeof accountSorts;

export type AccountFilters = { search: string; status: AccountStatusFilter | ""; role: AccountRoleFilter | ""; sort: AccountSort };

function pick<T extends string>(options: Record<T, string>, value: unknown): T | "" {
  return typeof value === "string" && Object.hasOwn(options, value) ? value as T : "";
}

export function parseAccountFilters(raw: { q?: unknown; status?: unknown; role?: unknown; sort?: unknown }): AccountFilters {
  return {
    search: (typeof raw.q === "string" ? raw.q : "").trim().replace(/[<>"'`]/g, "").slice(0, 80).toLocaleLowerCase("vi-VN"),
    status: pick(accountStatusFilters, raw.status),
    role: pick(accountRoleFilters, raw.role),
    sort: pick(accountSorts, raw.sort) || "newest",
  };
}

/** /admin/accounts URL for the given filters; the default sort and page 1 are left out. */
export function accountsHref(filters: Partial<AccountFilters>, extra: { page?: number; message?: string } = {}) {
  const params = new URLSearchParams();
  if (extra.message) params.set("message", extra.message);
  if (filters.search) params.set("q", filters.search);
  if (filters.status) params.set("status", filters.status);
  if (filters.role) params.set("role", filters.role);
  if (filters.sort && filters.sort !== "newest") params.set("sort", filters.sort);
  if (extra.page && extra.page > 1) params.set("page", String(extra.page));
  const query = params.toString();
  return "/admin/accounts" + (query ? "?" + query : "");
}
