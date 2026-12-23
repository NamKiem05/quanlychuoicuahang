/*
 * Ingredient stock (/dashboard/stock/*, migration 202612230003). Labels, parsing of typed quantities
 * and the ingredient import sheet. The database decides everything (inventory_* functions); these
 * helpers only prepare what the forms send and format what the pages show. No imports, so the unit
 * tests load this file directly.
 */

export const ingredientImageBucket = "store-ingredient-images";
export const ingredientImageTypes: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export const issueKinds = {
  internal_use: "Dùng nội bộ",
  production: "Phục vụ sản xuất",
  spoiled: "Nguyên liệu hỏng",
  disposal: "Xuất hủy",
} as const;
export type IssueKind = keyof typeof issueKinds;
export function isIssueKind(value: unknown): value is IssueKind {
  return typeof value === "string" && Object.hasOwn(issueKinds, value);
}

export const movementKinds = {
  receipt: "Nhập kho", issue: "Xuất kho", count: "Kiểm kê", sale: "Bán hàng", transfer_out: "Chuyển đi", transfer_in: "Chuyển đến",
} as const;
export type MovementKind = keyof typeof movementKinds;
export function isMovementKind(value: unknown): value is MovementKind {
  return typeof value === "string" && Object.hasOwn(movementKinds, value);
}

/** The ledger filter: one kind, or "transfer" for both sides of a transfer. */
export const movementFilters = { receipt: "Nhập kho", issue: "Xuất kho", count: "Kiểm kê", sale: "Bán hàng", transfer: "Điều chuyển" } as const;
export type MovementFilter = keyof typeof movementFilters;
export function isMovementFilter(value: unknown): value is MovementFilter {
  return typeof value === "string" && Object.hasOwn(movementFilters, value);
}

export const documentStatuses = { draft: "Nháp", confirmed: "Đã xác nhận", cancelled: "Đã hủy" } as const;
export type DocumentStatus = keyof typeof documentStatuses;
export function isDocumentStatus(value: unknown): value is DocumentStatus {
  return typeof value === "string" && Object.hasOwn(documentStatuses, value);
}

export const ingredientFilters = { active: "Đang dùng", low: "Sắp hết", out: "Hết hàng", inactive: "Ngừng dùng", all: "Tất cả" } as const;
export type IngredientFilter = keyof typeof ingredientFilters;
export function readIngredientFilter(value: unknown): IngredientFilter {
  return typeof value === "string" && Object.hasOwn(ingredientFilters, value) ? (value as IngredientFilter) : "active";
}

/** Common units offered in the form (any short text is accepted). */
export const commonUnits = ["g", "kg", "ml", "lít", "cái", "quả", "hộp", "chai", "lon", "gói", "bao", "thùng", "bó", "miếng"] as const;

/**
 * A quantity typed in Vietnamese: "1,5" and "1.5" are one and a half, "1.000" and "1.000,5" use the dot
 * for thousands. Returns the number as a plain decimal string with at most `decimals` places (what the
 * database parses), or null when empty, not a number, not above zero (unless allowZero) or too large.
 */
export function parseQuantity(input: unknown, { decimals = 3, allowZero = false, max = 1_000_000_000 } = {}): string | null {
  if (typeof input === "number") input = String(input);
  if (typeof input !== "string") return null;
  let text = input.trim().replace(/\s+/g, "");
  if (!text) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) text = text.replace(/\./g, "").replace(",", ".");
  else if (/^\d+,\d+$/.test(text)) text = text.replace(",", ".");
  else if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > decimals) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value > max || (allowZero ? value < 0 : value <= 0)) return null;
  const cleanWhole = whole.replace(/^0+(?=\d)/, "");
  const cleanFraction = fraction.replace(/0+$/, "");
  return cleanFraction ? `${cleanWhole}.${cleanFraction}` : cleanWhole;
}

/** "1.250,5" for a quantity (up to 3 decimals, Vietnamese separators). */
export function formatQuantity(value: number | string | null | undefined) {
  const number = Number(value ?? 0);
  return (Number.isFinite(number) ? number : 0).toLocaleString("vi-VN", { maximumFractionDigits: 3 });
}

/** "1,5 kg" — with the purchase unit when the quantity is a whole number of it, else in the base unit. */
export function formatStock(qty: number, baseUnit: string, purchase?: { unit: string | null; factor: number | null }) {
  const base = `${formatQuantity(qty)} ${baseUnit}`;
  if (!purchase?.unit || !purchase.factor || purchase.factor <= 1 || qty <= 0) return base;
  return `${base} (≈ ${formatQuantity(Math.round(qty / purchase.factor * 1000) / 1000)} ${purchase.unit})`;
}

export type StockLevel = "negative" | "out" | "low" | "ok";
/** Negative when sales took more than the stock, out when nothing is left, low at or under the minimum (when one is set). */
export function stockLevel(qty: number, minStock: number): StockLevel {
  if (qty < 0) return "negative";
  if (!(qty > 0)) return "out";
  if (minStock > 0 && qty <= minStock) return "low";
  return "ok";
}
export const stockLevelLabels: Record<StockLevel, string> = { negative: "Âm kho", out: "Hết hàng", low: "Sắp hết", ok: "Đủ hàng" };

/** Days until an expiry date (negative when past), counted in Vietnam days. */
export function daysUntil(expiry: string, today: string) {
  return Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** An ingredient code as the database keeps it: upper case, no spaces; null when empty, false when not allowed. */
export function cleanIngredientCode(value: unknown): string | null | false {
  const code = String(value ?? "").trim().replace(/\s+/g, "").toUpperCase();
  if (!code) return null;
  return /^[A-Z0-9][A-Z0-9._-]{0,29}$/.test(code) ? code : false;
}

export type IngredientInput = {
  code: string; name: string; category: string; base_unit: string; purchase_unit: string; purchase_factor: string;
  reference_price: string; min_stock: string; note: string;
};

/** Checks an ingredient form; returns the data for inventory_save_ingredient or the first problem. */
export function validateIngredient(input: Record<string, unknown>): { data: IngredientInput } | { error: string } {
  const text = (key: string, max: number) => String(input[key] ?? "").trim().replace(/\s+/g, " ").slice(0, max);
  const name = text("name", 120);
  if (name.length < 2) return { error: "Tên nguyên liệu cần ít nhất 2 ký tự." };
  const code = cleanIngredientCode(input.code);
  if (code === false) return { error: "Mã nguyên liệu chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang (tối đa 30 ký tự)." };
  const baseUnit = text("base_unit", 20);
  if (!baseUnit) return { error: "Hãy chọn đơn vị tính tồn kho." };
  const purchaseUnit = text("purchase_unit", 20);
  const factorText = String(input.purchase_factor ?? "").trim();
  let factor = "";
  if (purchaseUnit || factorText) {
    if (!purchaseUnit) return { error: "Hãy nhập đơn vị mua hàng hoặc bỏ trống cả hệ số quy đổi." };
    if (purchaseUnit.toLocaleLowerCase("vi-VN") === baseUnit.toLocaleLowerCase("vi-VN")) return { error: "Đơn vị mua hàng phải khác đơn vị tồn kho." };
    const parsed = parseQuantity(factorText, { decimals: 6, max: 1_000_000 });
    if (!parsed) return { error: `Hãy nhập 1 ${purchaseUnit} bằng bao nhiêu ${baseUnit}.` };
    factor = parsed;
  }
  const priceText = String(input.reference_price ?? "").trim();
  const price = priceText ? priceText.replace(/\s*(đ|vnd|vnđ|₫)$/iu, "").replace(/[\s.,]/g, "") : "";
  if (price && !/^\d{1,11}$/.test(price)) return { error: "Giá mua tham khảo không hợp lệ." };
  const minText = String(input.min_stock ?? "").trim();
  const minStock = minText ? parseQuantity(minText, { allowZero: true }) : "0";
  if (minStock === null) return { error: "Tồn tối thiểu không hợp lệ (tối đa 3 chữ số thập phân)." };
  return { data: {
    code: code ?? "", name, category: text("category", 60), base_unit: baseUnit, purchase_unit: purchaseUnit, purchase_factor: factor,
    reference_price: price, min_stock: minStock, note: String(input.note ?? "").trim().slice(0, 500),
  } };
}

export type DocumentLineInput = { ingredient_id: string; unit: "base" | "purchase"; quantity: string; unit_price?: string; expiry_date?: string };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Lines of a receipt (withPrice) or an issue, as sent by the line editor (JSON). Returns them cleaned
 * for the database, or the first problem (line numbers start at 1).
 */
export function readDocumentLines(json: unknown, withPrice: boolean): { lines: DocumentLineInput[] } | { error: string } {
  let value: unknown;
  try { value = JSON.parse(String(json ?? "")); } catch { return { error: "Danh sách nguyên liệu không hợp lệ." }; }
  if (!Array.isArray(value) || value.length === 0) return { error: "Hãy thêm ít nhất một nguyên liệu." };
  if (value.length > 200) return { error: "Mỗi phiếu tối đa 200 dòng." };
  const lines: DocumentLineInput[] = [];
  const seen = new Set<string>();
  for (const [index, item] of value.entries()) {
    const at = `Dòng ${index + 1}`;
    if (!item || typeof item !== "object") return { error: `${at}: không hợp lệ.` };
    const row = item as Record<string, unknown>;
    const id = String(row.ingredient_id ?? "");
    if (!uuidPattern.test(id)) return { error: `${at}: hãy chọn nguyên liệu.` };
    const unit = row.unit === "purchase" ? "purchase" : "base";
    if (!withPrice) {
      const key = `${id}|${unit}`;
      if (seen.has(key)) return { error: `${at}: nguyên liệu bị lặp, hãy gộp vào một dòng.` };
      seen.add(key);
    }
    const quantity = parseQuantity(row.quantity);
    if (!quantity) return { error: `${at}: số lượng phải lớn hơn 0 (tối đa 3 chữ số thập phân).` };
    const line: DocumentLineInput = { ingredient_id: id, unit, quantity };
    if (withPrice) {
      const price = String(row.unit_price ?? "").replace(/[\s.,]/g, "");
      if (!/^\d{1,11}$/.test(price)) return { error: `${at}: đơn giá không hợp lệ.` };
      line.unit_price = String(Number(price));
      const expiry = String(row.expiry_date ?? "").trim();
      if (expiry && !datePattern.test(expiry)) return { error: `${at}: hạn sử dụng không hợp lệ.` };
      if (expiry) line.expiry_date = expiry;
    }
    lines.push(line);
  }
  return { lines };
}

/* Recipes (phase 2, 202612240001). */

/** Where the cost of an ingredient comes from (inventory_unit_cost), or of a prep line. */
export const costSourceLabels = {
  average: "Bình quân tồn kho",
  last: "Giá vốn lần cuối",
  reference: "Giá tham khảo",
  prep: "Theo bán thành phẩm",
} as const;
export function costSourceLabel(source: unknown) {
  return typeof source === "string" && source in costSourceLabels ? costSourceLabels[source as keyof typeof costSourceLabels] : "Chưa có giá";
}

/** A recipe line as the editor sends it: "i:<id>" for an ingredient, "p:<id>" for a prep. */
export type RecipeEditorLine = { ref: string; quantity: string; waste_pct: string };
export type RecipeLineInput = { ingredient_id?: string; prep_id?: string; quantity: string; waste_pct: string };
export const maxRecipeLines = 100;

/** Waste in percent: empty is 0; "12,5" and "12.5" are accepted; from 0 to 99,99. */
export function parseWaste(input: unknown): string | null {
  const text = String(input ?? "").trim().replace(",", ".");
  if (!text) return "0";
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return null;
  return String(Number(text));
}

/**
 * Lines of a recipe from the editor (JSON). Rows without an ingredient and a quantity are dropped (the
 * editor keeps one empty row); returns the lines for the database or the first problem.
 */
export function readRecipeLines(json: unknown): { lines: RecipeLineInput[] } | { error: string } {
  let value: unknown;
  try { value = JSON.parse(String(json ?? "")); } catch { return { error: "Danh sách nguyên liệu không hợp lệ." }; }
  if (!Array.isArray(value)) return { error: "Danh sách nguyên liệu không hợp lệ." };
  const lines: RecipeLineInput[] = [];
  const seen = new Set<string>();
  for (const [index, item] of value.entries()) {
    const at = `Dòng ${index + 1}`;
    if (!item || typeof item !== "object") return { error: `${at}: không hợp lệ.` };
    const row = item as Record<string, unknown>;
    const ref = String(row.ref ?? "");
    const typed = String(row.quantity ?? "").trim();
    if (!ref && !typed) continue;
    const match = /^([ip]):([0-9a-f-]{36})$/i.exec(ref);
    if (!match || !uuidPattern.test(match[2])) return { error: `${at}: hãy chọn nguyên liệu.` };
    if (seen.has(ref)) return { error: `${at}: nguyên liệu bị lặp, hãy gộp vào một dòng.` };
    seen.add(ref);
    const quantity = parseQuantity(typed, { max: 1_000_000 });
    if (!quantity) return { error: `${at}: định lượng phải lớn hơn 0 (tối đa 3 chữ số thập phân).` };
    const waste = parseWaste(row.waste_pct);
    if (waste === null) return { error: `${at}: hao hụt từ 0 đến 99,99%.` };
    lines.push(match[1] === "i" ? { ingredient_id: match[2], quantity, waste_pct: waste } : { prep_id: match[2], quantity, waste_pct: waste });
  }
  if (!lines.length) return { error: "Hãy thêm ít nhất một nguyên liệu vào công thức." };
  if (lines.length > maxRecipeLines) return { error: `Mỗi công thức tối đa ${maxRecipeLines} dòng.` };
  return { lines };
}

/** The quantity a line costs: what goes into the dish plus its waste (100 g with 10% waste is 110 g). */
export function withWaste(quantity: number, wastePct: number) {
  return quantity * (1 + wastePct / 100);
}

/** Food cost: the share of the selling price spent on ingredients, in percent (2 decimals), or null. */
export function foodCostPercent(cost: number | null, selling: number) {
  if (cost === null || !(selling > 0)) return null;
  return Math.round((cost / selling) * 10_000) / 100;
}

/** "Cao" from 40% of the selling price, "Cần xem" from 35%: a common F&B rule of thumb, not a law. */
export function foodCostLevel(percent: number | null): "high" | "watch" | "ok" | null {
  if (percent === null) return null;
  return percent >= 40 ? "high" : percent >= 35 ? "watch" : "ok";
}

/* Ingredient import sheet: the heading row among the first 10 rows, columns in any order. */
const plain = (value: unknown) => String(value ?? "").toLocaleLowerCase("vi-VN").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();
const importColumns = {
  code: ["ma", "ma nguyen lieu", "ma nl", "code"],
  name: ["ten", "ten nguyen lieu", "nguyen lieu", "ten nl"],
  category: ["nhom", "nhom nguyen lieu", "danh muc", "loai"],
  base_unit: ["don vi", "don vi tinh", "don vi co so", "don vi ton kho", "dvt"],
  purchase_unit: ["don vi mua", "don vi mua hang", "don vi nhap"],
  purchase_factor: ["quy doi", "he so", "he so quy doi"],
  reference_price: ["gia", "gia mua", "gia nhap", "gia tham khao", "gia mua tham khao"],
  min_stock: ["ton toi thieu", "toi thieu", "muc toi thieu"],
} as const;
type ImportColumn = keyof typeof importColumns;
export const maxImportRows = 500;

export type ImportRow = { row: number; data: IngredientInput } | { row: number; name: string; error: string };
export type ImportSheet = { ok: true; rows: ImportRow[]; truncated: boolean } | { ok: false; reason: "no-header" };

/** Ingredients from a spreadsheet; Tên and Đơn vị are required columns. Each row is checked like the form. */
export function readIngredientSheet(rows: readonly (readonly unknown[])[]): ImportSheet {
  let header = -1;
  let column: Partial<Record<ImportColumn, number>> = {};
  for (let index = 0; index < Math.min(rows.length, 10) && header < 0; index += 1) {
    const found: Partial<Record<ImportColumn, number>> = {};
    rows[index].forEach((cell, position) => {
      const heading = plain(cell);
      for (const key of Object.keys(importColumns) as ImportColumn[]) {
        if (found[key] === undefined && (importColumns[key] as readonly string[]).includes(heading)) found[key] = position;
      }
    });
    if (found.name !== undefined && found.base_unit !== undefined) { header = index; column = found; }
  }
  if (header < 0) return { ok: false, reason: "no-header" };
  const result: ImportRow[] = [];
  let truncated = false;
  rows.slice(header + 1).forEach((cells, offset) => {
    const value = (key: ImportColumn) => {
      const position = column[key];
      const cell = position === undefined ? "" : cells[position];
      return typeof cell === "number" ? String(cell) : String(cell ?? "").trim();
    };
    if (!cells.some((cell) => String(cell ?? "").trim())) return;
    if (result.length >= maxImportRows) { truncated = true; return; }
    const row = header + offset + 2;
    const checked = validateIngredient(Object.fromEntries((Object.keys(importColumns) as ImportColumn[]).map((key) => [key, value(key)])));
    result.push("error" in checked ? { row, name: value("name"), error: checked.error } : { row, data: checked.data });
  });
  return { ok: true, rows: result, truncated };
}

/** A database error as a message for the people using the stock pages. */
export function stockErrorMessage(error: { code?: string; message?: string; details?: string } | null, fallback = "Chưa lưu được. Hãy thử lại.") {
  if (!error) return fallback;
  switch (error.code) {
    case "42501": return "Bạn không có quyền làm việc này trong kho của quán.";
    case "P0004": {
      const name = error.message?.replace(/^insufficient stock:\s*/, "");
      return `Không đủ tồn kho${name ? ` cho "${name}"` : ""}. Phiếu chưa được ghi, hãy kiểm tra số lượng.`;
    }
    case "55000": return "Phiếu đã xác nhận hoặc đã hủy nên không sửa được nữa.";
    case "P0006": return "Công thức vừa được người khác sửa. Hãy tải lại trang để xem bản mới rồi sửa tiếp.";
    case "23503": return "Bán thành phẩm này đang được dùng trong công thức khác nên chưa xóa được. Hãy ngừng dùng thay vì xóa.";
    case "23505": return "Tên hoặc mã này đã có trong kho của quán.";
    case "P0002": return "Không tìm thấy dữ liệu này nữa. Hãy tải lại trang.";
    case "PGRST202": case "42883": case "42P01": return "Cần chạy migration 202612230003_inventory_foundation.sql trước khi dùng kho nguyên liệu.";
    case "22023": case "23514": case "22003": {
      const line = error.message?.match(/line (\d+)/)?.[1];
      if (error.message?.includes("unknown warehouse")) return "Kho đã chọn không còn dùng hoặc không thuộc quán. Hãy tải lại trang và chọn kho khác.";
      if (error.message?.includes("same warehouse")) return "Kho chuyển đi và kho nhận phải khác nhau.";
      if (error.message?.includes("warehouse limit")) return "Quán đã có đủ 5 kho đang dùng. Hãy ngừng dùng một kho trước khi thêm kho mới.";
      if (error.message?.includes("invalid warehouse name")) return "Tên kho cần từ 2 đến 80 ký tự.";
      if (error.message?.includes("default warehouse stays")) return "Kho mặc định luôn được dùng, không ngừng dùng được.";
      if (error.message?.includes("sales warehouse stays")) return "Kho này đang bị trừ khi bán. Hãy chọn kho khác để trừ khi bán trước.";
      if (error.message?.includes("warehouse has stock")) return "Kho còn hàng (hoặc đang âm). Hãy điều chuyển hết sang kho khác hoặc kiểm kê về 0 trước.";
      if (error.message?.includes("warehouse has drafts")) return "Kho còn phiếu nhập hoặc phiếu kiểm kê nháp. Hãy xác nhận hoặc hủy các phiếu đó trước.";
      if (error.message?.includes("duplicate ingredient")) return `Dòng ${line}: nguyên liệu bị lặp, hãy gộp vào một dòng.`;
      if (error.message?.includes("uses itself")) return line ? `Dòng ${line}: bán thành phẩm không được dùng chính nó.` : "Bán thành phẩm đang dùng lại chính nó qua một bán thành phẩm khác.";
      if (error.message?.includes("without price")) return "Công thức còn nguyên liệu chưa có giá. Hãy nhập kho hoặc ghi giá tham khảo cho nguyên liệu đó trước.";
      if (error.message?.includes("recipe has no lines")) return "Hãy thêm ít nhất một nguyên liệu vào công thức.";
      if (error.message?.includes("nesting too deep")) return "Bán thành phẩm lồng nhau quá nhiều tầng (tối đa 6).";
      if (error.message?.includes("invalid yield")) return "Sản lượng mỗi mẻ phải lớn hơn 0 và có đơn vị.";
      if (error.message?.includes("invalid name")) return "Tên bán thành phẩm cần từ 2 đến 120 ký tự.";
      if (error.message?.includes("inactive")) return `Dòng ${line}: nguyên liệu đã ngừng dùng.`;
      if (error.message?.includes("unknown ingredient")) return `Dòng ${line}: không tìm thấy nguyên liệu.`;
      if (error.message?.includes("unit")) return line ? `Dòng ${line}: nguyên liệu không có đơn vị mua hàng này.` : "Đơn vị mua hàng không hợp lệ.";
      if (error.message?.includes("date")) return "Ngày không hợp lệ (không được sau ngày mai hoặc trước năm 2020).";
      if (error.message?.includes("nothing counted")) return "Hãy nhập số đếm thực tế cho ít nhất một nguyên liệu.";
      if (error.message?.includes("nothing to count")) return "Không có nguyên liệu đang dùng nào để kiểm kê.";
      if (error.message?.includes("no lines")) return "Phiếu chưa có nguyên liệu nào.";
      if (error.message?.includes("image")) return "Ảnh nguyên liệu chưa tải lên được. Hãy chọn lại ảnh.";
      return "Dữ liệu chưa hợp lệ. Hãy kiểm tra lại các ô đã nhập.";
    }
    default: return fallback;
  }
}

/** A price per base unit (đ/g, đ/ml): small prices keep up to two decimals so 0,35 đ/g does not read as 0 đ. */
export function formatUnitCost(value: number, unit: string) {
  const digits = Math.abs(value) < 100 ? 2 : 0;
  return `${value.toLocaleString("vi-VN", { maximumFractionDigits: digits })} đ/${unit}`;
}
