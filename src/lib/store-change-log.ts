/**
 * Store owner view of the data change log (owner_data_changes, 202612140014): which changes the page
 * shows, the label of each row and the old/new values in plain Vietnamese.
 */
import { columnLabel, formatChangeValue } from "./security/data-change-labels.ts";
import { staffRoleLabels } from "./store-permissions.ts";
import { expenseCategories } from "./finance.ts";
import { issueKinds } from "./inventory.ts";

export const ownerChangeGroups = {
  "": "Tất cả",
  menu: "Món và giá",
  bank: "Tài khoản ngân hàng",
  store: "Cấu hình quán",
  staff: "Nhân viên",
  promotions: "Mã khuyến mãi",
  finance: "Tài chính",
  inventory: "Kho nguyên liệu",
} as const;
export type OwnerChangeGroup = keyof typeof ownerChangeGroups;

/** What was changed, as a short noun: "Món", "Mã khuyến mãi"… */
export const ownerTableLabels: Record<string, string> = {
  products: "Món",
  product_options: "Tùy chọn món",
  product_option_groups: "Nhóm tùy chọn",
  store_promotions: "Mã khuyến mãi",
  store_payment_methods: "Tài khoản ngân hàng",
  stores: "Thông tin quán",
  store_members: "Nhân viên",
  store_staff_invitations: "Lời mời nhân viên",
  product_costs: "Giá vốn món",
  store_expenses: "Khoản chi",
  order_adjustments: "Hoàn tiền đơn",
  inventory_ingredients: "Nguyên liệu",
  inventory_suppliers: "Nhà cung cấp",
  inventory_receipts: "Phiếu nhập kho",
  inventory_issues: "Phiếu xuất kho",
  inventory_counts: "Phiếu kiểm kê",
  inventory_warehouses: "Kho",
  inventory_recipes: "Công thức",
  inventory_transfers: "Phiếu điều chuyển kho",
};

/** Verb of the row: adding a staff member reads "Thêm", an invitation "Mời"… */
export function ownerChangeVerb(table: string, operation: string) {
  if (table === "store_staff_invitations") return operation === "insert" ? "Mời" : operation === "delete" ? "Xóa lời mời" : "Cập nhật lời mời";
  if (table === "store_members") return operation === "insert" ? "Thêm" : operation === "delete" ? "Gỡ" : "Đổi vai trò";
  return operation === "insert" ? "Thêm" : operation === "delete" ? "Xóa" : "Sửa";
}

/** "sensitive": money goes to another account or someone gets access; shown with a warning colour. */
export function ownerChangeTone(table: string, changes: Record<string, unknown>) {
  if (table === "store_payment_methods" || table === "store_members") return "sensitive";
  if (table === "products" && ("price_vnd" in changes || "sale_price_vnd" in changes)) return "price";
  return "normal";
}

const statusNames: Record<string, Record<string, string>> = {
  products: { draft: "Nháp", active: "Đang bán", archived: "Đã ẩn" },
  stores: { draft: "Bản nháp", pending: "Chờ duyệt", active: "Đang hoạt động", suspended: "Tạm khóa" },
  store_staff_invitations: { pending: "Chờ trả lời", accepted: "Đã nhận lời", declined: "Đã từ chối", revoked: "Đã hủy", expired: "Hết hạn" },
  inventory_receipts: { draft: "Nháp", confirmed: "Đã xác nhận", cancelled: "Đã hủy" },
  inventory_counts: { draft: "Nháp", confirmed: "Đã xác nhận", cancelled: "Đã hủy" },
};
const valueNames: Record<string, Record<string, string>> = {
  staff_role: staffRoleLabels,
  role: { owner: "Chủ cửa hàng", staff: "Nhân viên" },
  discount_type: { percent: "Giảm theo %", fixed: "Giảm số tiền" },
  selection_mode: { single: "Chọn một", multiple: "Chọn nhiều" },
  category: expenseCategories,
  method: { direct: "Nhập trực tiếp", recipe: "Theo công thức" },
  kind: { refund: "Hoàn tiền", dish: "Món", prep: "Bán thành phẩm", ...issueKinds },
  storefront_style: { original: "Nguyên bản", modern: "Hiện đại", cozy: "Ấm cúng", minimal: "Tối giản", bold: "Nổi bật", fresh: "Tươi mới", classic: "Cổ điển" },
};
const imageColumns = new Set(["image_url", "logo_url", "banner_url", "banner_urls", "favicon_url"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One stored value as the owner reads it. */
export function ownerChangeValue(table: string, column: string, value: unknown): string {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) return "—";
  if (imageColumns.has(column)) return "Có ảnh";
  if (typeof value === "string") {
    const named = (column === "status" ? statusNames[table] : valueNames[column])?.[value];
    if (named) return named;
    if (uuidPattern.test(value)) return "Đã chọn";
  }
  if (column === "discount_value" && typeof value === "number") return formatChangeValue("discount_value", value);
  if (typeof value === "object") return "Đã cập nhật";
  return formatChangeValue(column, value);
}

export type OwnerChangeLine = { label: string; from: string | null; to: string };

/** Old/new pairs of an update, or the values of an added or removed row. */
export function ownerChangeLines(table: string, operation: string, changes: Record<string, unknown> | null): OwnerChangeLine[] {
  return Object.entries(changes ?? {}).map(([column, value]) => {
    if (operation === "update" && value && typeof value === "object" && "old" in value && "new" in value) {
      const pair = value as { old: unknown; new: unknown };
      return { label: columnLabel(column), from: ownerChangeValue(table, column, pair.old), to: ownerChangeValue(table, column, pair.new) };
    }
    return { label: columnLabel(column), from: null, to: ownerChangeValue(table, column, value) };
  }).filter((line) => !(operation !== "update" && line.to === "—"));
}
