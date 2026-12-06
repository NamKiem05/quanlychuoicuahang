// Menu import (/dashboard/menu/import, migration 202612060011): from photos (Gemini) or from an Excel/CSV file.
// No imports: unit tests load it.

export const maxMenuPhotos = 5;
/**
 * Photos are shrunk in the browser (longest side 1568 px, JPEG) before upload; these limits apply after that.
 * The photos go through a server action: Vercel refuses requests over 4.5 MB, so all photos together stay under 4 MB.
 */
export const maxMenuPhotoBytes = 3_000_000;
export const maxMenuPhotosBytes = 4_000_000;
export const menuPhotoLongestSide = 1568;
export const menuPhotoTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export type MenuPhotoType = (typeof menuPhotoTypes)[number];
export const maxImportedDishes = 300;
export const defaultMonthlyMenuImports = 10;

export type ImportedSize = { name: string; price_vnd: number };
/** A dish as read from the photos: the price may be missing (null) until the merchant fills it in. */
export type ImportedDish = { category: string; name: string; description: string; price_vnd: number | null; sizes: ImportedSize[] };
/** A dish of the reviewed draft, ready for import_menu_dishes(). */
export type ReviewedDish = { category: string; category_slug: string; name: string; slug: string; description: string; price_vnd: number; sizes: ImportedSize[] };

/** The JSON the model must answer with (structured output: every object closed, every field required). */
export const menuExtractionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["is_menu", "dishes"],
  properties: {
    is_menu: { type: "boolean" },
    dishes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["category", "name", "description", "price_vnd", "sizes"],
        properties: {
          category: { type: "string" },
          name: { type: "string" },
          description: { type: "string" },
          price_vnd: { anyOf: [{ type: "integer" }, { type: "null" }] },
          sizes: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "price_vnd"],
              properties: { name: { type: "string" }, price_vnd: { type: "integer" } },
            },
          },
        },
      },
    },
  },
} as const;

const text = (value: unknown, max: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max).trim() : "";

/**
 * A price in VND, or null. Menus write thousands short ("35" for 35.000₫); no dish costs under 1.000₫,
 * so 1–999 is read as thousands.
 */
export function menuPrice(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
  const price = value > 0 && value < 1000 ? value * 1000 : value;
  return price <= 1_000_000_000 ? price : null;
}

/** Sizes of a dish: 2–20 with distinct names and a price each; anything else means no sizes. */
function readSizes(value: unknown): ImportedSize[] {
  if (!Array.isArray(value)) return [];
  const sizes: ImportedSize[] = [];
  for (const item of value.slice(0, 20)) {
    const name = text(item?.name, 80);
    const price = menuPrice(item?.price_vnd);
    if (!name || price === null || sizes.some((size) => size.name.toLowerCase() === name.toLowerCase())) continue;
    sizes.push({ name, price_vnd: price });
  }
  return sizes.length >= 2 ? sizes : [];
}

/** The model's answer, checked and tidied; null when it is not the JSON asked for. */
export function normalizeMenuExtraction(value: unknown): { isMenu: boolean; dishes: ImportedDish[] } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { is_menu: isMenu, dishes } = value as { is_menu?: unknown; dishes?: unknown };
  if (typeof isMenu !== "boolean" || !Array.isArray(dishes)) return null;
  const result: ImportedDish[] = [];
  const seen = new Set<string>();
  for (const dish of dishes) {
    if (result.length >= maxImportedDishes) break;
    const name = text(dish?.name, 160);
    if (!name) continue;
    const category = text(dish?.category, 100);
    // Two photos of the same page: keep the first copy of a dish.
    const key = `${category.toLowerCase()}|${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const sizes = readSizes(dish?.sizes);
    const price = sizes.length ? Math.min(...sizes.map((size) => size.price_vnd)) : menuPrice(dish?.price_vnd);
    result.push({ category, name, description: text(dish?.description, 2000), price_vnd: price, sizes });
  }
  return { isMenu, dishes: result };
}

/** Same rule as slugify() in the dashboard actions; a name without Latin letters gets the fallback. */
export function menuSlug(value: string, fallback: string) {
  const slug = value.toLocaleLowerCase("vi-VN").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120).replace(/-$/, "");
  return slug || fallback;
}

/**
 * The draft the merchant reviewed, as sent by the browser: checked again on the server.
 * Every dish needs a price; slugs are made here, never taken from the browser.
 */
export function readReviewedDishes(json: string): ReviewedDish[] | "empty" | "price" | "invalid" {
  if (json.length > 400_000) return "invalid";
  let value: unknown;
  try { value = JSON.parse(json); } catch { return "invalid"; }
  if (!Array.isArray(value) || value.length > maxImportedDishes) return "invalid";
  if (!value.length) return "empty";
  const dishes: ReviewedDish[] = [];
  for (const dish of value) {
    if (!dish || typeof dish !== "object") return "invalid";
    const name = text(dish.name, 161);
    const category = text(dish.category, 101);
    const description = text(dish.description, 2001);
    if (!name || name.length > 160 || category.length > 100 || description.length > 2000) return "invalid";
    const sizes = Array.isArray(dish.sizes) ? dish.sizes : [];
    if (sizes.length === 1 || sizes.length > 20) return "invalid";
    const readSizesList: ImportedSize[] = [];
    for (const size of sizes) {
      const sizeName = text(size?.name, 81);
      if (!sizeName || sizeName.length > 80 || !Number.isSafeInteger(size?.price_vnd) || size.price_vnd < 0 || size.price_vnd > 1_000_000_000) return "price";
      if (readSizesList.some((other) => other.name.toLowerCase() === sizeName.toLowerCase())) return "invalid";
      readSizesList.push({ name: sizeName, price_vnd: size.price_vnd });
    }
    const price = readSizesList.length ? Math.min(...readSizesList.map((size) => size.price_vnd)) : dish.price_vnd;
    if (!Number.isSafeInteger(price) || price < 0 || price > 1_000_000_000) return "price";
    dishes.push({
      category, category_slug: category ? menuSlug(category, "danh-muc") : "", name, slug: menuSlug(name, "mon"),
      description, price_vnd: price, sizes: readSizesList,
    });
  }
  return dishes;
}

/** The real type of an uploaded photo, from its first bytes (the browser's claim is not trusted). */
export function menuPhotoType(bytes: Uint8Array): MenuPhotoType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte)) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Lower case, no diacritics, single spaces: for matching column headings. */
const plain = (value: unknown) => String(value ?? "").toLocaleLowerCase("vi-VN").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();

const sheetColumns = {
  category: ["danh muc", "nhom", "nhom mon", "loai"],
  name: ["ten mon", "ten", "mon", "ten san pham"],
  price: ["gia", "gia ban", "don gia", "gia vnd"],
  description: ["mo ta", "ghi chu"],
  size: ["kich co", "size", "co"],
} as const;
type SheetColumn = keyof typeof sheetColumns;

/** A price cell: a number, or text such as "35k", "35.000đ", "35,000", "35 000", "35 nghìn". */
export function sheetPrice(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? menuPrice(Math.round(value)) : null;
  const cell = String(value ?? "").trim().toLowerCase();
  if (!cell) return null;
  const thousands = /k\s*$/.test(cell) || /\b(nghin|ngan)\b/.test(plain(cell));
  const digits = cell.replace(/\D/g, "");
  if (!digits || digits.length > 10) return null;
  return menuPrice(Number(digits) * (thousands ? 1000 : 1));
}

export type SheetResult =
  | { ok: true; dishes: ImportedDish[]; skipped: number; truncated: boolean }
  | { ok: false; reason: "no-header" };

/**
 * Dishes from a spreadsheet (rows of cells). The heading row is found among the first 10 rows by its names
 * (Danh mục, Tên món, Giá, Mô tả, Kích cỡ), in any order; Tên món and Giá are required. An empty category
 * repeats the one above (merged cells). Rows with the same category and name and different sizes become one
 * dish with sizes; with one size only, the size is ignored.
 */
export function readMenuSheet(rows: readonly (readonly unknown[])[]): SheetResult {
  let header = -1;
  let column: Partial<Record<SheetColumn, number>> = {};
  for (let index = 0; index < Math.min(rows.length, 10) && header < 0; index += 1) {
    const found: Partial<Record<SheetColumn, number>> = {};
    rows[index].forEach((cell, position) => {
      const heading = plain(cell);
      for (const key of Object.keys(sheetColumns) as SheetColumn[]) {
        if (found[key] === undefined && (sheetColumns[key] as readonly string[]).includes(heading)) found[key] = position;
      }
    });
    if (found.name !== undefined && found.price !== undefined) { header = index; column = found; }
  }
  if (header < 0) return { ok: false, reason: "no-header" };

  // A spreadsheet cell as text: numbers count too (a beer called "333", a "500" ml size).
  const cellText = (value: unknown, max: number) => text(typeof value === "number" ? String(value) : value, max);
  const cell = (row: readonly unknown[], key: SheetColumn) => {
    const position = column[key];
    return position === undefined ? undefined : row[position];
  };
  type Entry = { dish: ImportedDish; lines: { size: string; price: number | null }[] };
  const entries: Entry[] = [];
  const byKey = new Map<string, Entry>();
  let category = "";
  let skipped = 0;
  let truncated = false;
  for (const row of rows.slice(header + 1)) {
    const categoryCell = cellText(cell(row, "category"), 100);
    if (categoryCell) category = categoryCell;
    const name = cellText(cell(row, "name"), 160);
    if (!name) { if (row.some((value) => cellText(value, 1))) skipped += 1; continue; }
    const key = `${category.toLowerCase()}|${name.toLowerCase()}`;
    let entry = byKey.get(key);
    if (!entry) {
      if (entries.length >= maxImportedDishes) { truncated = true; continue; }
      entry = { dish: { category, name, description: "", price_vnd: null, sizes: [] }, lines: [] };
      byKey.set(key, entry);
      entries.push(entry);
    }
    if (!entry.dish.description) entry.dish.description = cellText(cell(row, "description"), 2000);
    entry.lines.push({ size: cellText(cell(row, "size"), 80), price: sheetPrice(cell(row, "price")) });
  }

  for (const { dish, lines } of entries) {
    const sizes: ImportedSize[] = [];
    for (const line of lines) {
      if (line.size && line.price !== null && sizes.length < 20 && !sizes.some((size) => size.name.toLowerCase() === line.size.toLowerCase())) {
        sizes.push({ name: line.size, price_vnd: line.price });
      }
    }
    if (sizes.length >= 2) {
      dish.sizes = sizes;
      dish.price_vnd = Math.min(...sizes.map((size) => size.price_vnd));
      skipped += lines.length - sizes.length;
    } else {
      dish.price_vnd = lines.find((line) => line.price !== null)?.price ?? null;
      skipped += lines.length - 1;
    }
  }
  return { ok: true, dishes: entries.map((entry) => entry.dish), skipped, truncated };
}

/**
 * Rows of a CSV file (Excel "CSV UTF-8"): quoted cells, doubled quotes, comma, semicolon or tab, whichever
 * the first line uses most.
 */
export function parseCsv(source: string): string[][] {
  const input = source.replace(/^\uFEFF/, "");
  const lineEnd = input.search(/\r?\n/);
  const firstLine = lineEnd < 0 ? input : input.slice(0, lineEnd);
  const delimiter = [",", ";", "\t"].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') { value += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else value += char;
    } else if (char === '"' && value === "") quoted = true;
    else if (char === delimiter) { row.push(value); value = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(value); rows.push(row); row = []; value = "";
    } else value += char;
  }
  if (value !== "" || row.length) { row.push(value); rows.push(row); }
  return rows;
}

/** Monthly readings per store, from AI_MENU_IMPORT_MONTHLY_LIMIT (0–1000), default 10. */
export function monthlyMenuImportLimit(value: string | undefined) {
  if (!value || !/^\d{1,4}$/.test(value.trim())) return defaultMonthlyMenuImports;
  return Math.min(Number(value), 1000);
}

/**
 * Gemini paid-tier list prices, USD per million tokens (input, output), as of 2026-12. On the free tier a
 * reading costs nothing; the estimate shows what it would cost on the paid tier. Unknown model: no estimate.
 */
const modelPrices: Record<string, [number, number]> = {
  "gemini-3.8-flash": [0.75, 3.75],
  "gemini-3.6-flash": [0.75, 3.75],
  "gemini-3.5-flash-lite": [0.3, 2.5],
};

/** Estimated cost of one reading in USD (6 decimals), from the token usage the API reports. */
export function menuImportCostUsd(model: string, usage: { input: number; output: number }) {
  const price = modelPrices[model];
  if (!price) return null;
  const cost = (usage.input * price[0] + usage.output * price[1]) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
