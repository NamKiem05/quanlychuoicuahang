/**
 * Content of a legal document version: sections, each holding a TipTap (ProseMirror) JSON document.
 * Never HTML. validateLegalContent() is the gate for everything an admin saves: it keeps only the
 * nodes, marks and attributes listed here, checks every link and returns a clean copy. The renderer
 * draws the same whitelist, so older or tampered data still cannot inject markup.
 *
 * No imports on purpose: the file is shared by server actions, the editor and node:test.
 */

export type LegalMark =
  | { type: "bold" | "italic" | "underline" }
  | { type: "link"; attrs: { href: string } };

export type LegalNode = {
  type: string;
  attrs?: Record<string, number>;
  content?: LegalNode[];
  text?: string;
  marks?: LegalMark[];
};

export type LegalDoc = { type: "doc"; content?: LegalNode[] };
export type LegalSection = { id: string; title: string; body: LegalDoc };
export type LegalContent = { intro?: LegalDoc; sections: LegalSection[] };

export const legalContentLimits = {
  sections: 60,
  sectionTitle: 200,
  sectionId: 64,
  depth: 12,
  nodesPerDoc: 8000,
  textPerNode: 20000,
  href: 2000,
  bytes: 400_000,
} as const;

/** Which children each node may hold. Leaf nodes map to an empty list. */
const allowedChildren: Record<string, readonly string[]> = {
  doc: ["paragraph", "heading", "bulletList", "orderedList", "blockquote", "table", "horizontalRule"],
  paragraph: ["text", "hardBreak"],
  heading: ["text", "hardBreak"],
  bulletList: ["listItem"],
  orderedList: ["listItem"],
  listItem: ["paragraph", "bulletList", "orderedList"],
  blockquote: ["paragraph", "bulletList", "orderedList"],
  table: ["tableRow"],
  tableRow: ["tableHeader", "tableCell"],
  tableHeader: ["paragraph", "bulletList", "orderedList"],
  tableCell: ["paragraph", "bulletList", "orderedList"],
  horizontalRule: [],
  hardBreak: [],
  text: [],
};

/** Headings inside a section body sit below the section title (h2). */
export const legalHeadingLevels = [3, 4] as const;

const sectionIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class LegalContentError extends Error {}

/**
 * A link target the public page may render: an in-page anchor, a path on this site, or an
 * http(s)/mailto/tel URL. Anything else (javascript:, data:, protocol-relative //host, backslashes)
 * returns null.
 */
export function safeLegalHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const href = value.trim();
  if (!href || href.length > legalContentLimits.href || /[\s\\\u0000-\u001f\u007f]/.test(href)) return null;
  if (href.startsWith("#")) return /^#[a-z0-9]+(?:-[a-z0-9]+)*$/.test(href) && href.length <= 65 ? href : null;
  if (href.startsWith("/")) return href.startsWith("//") ? null : href;
  try {
    const url = new URL(href);
    return ["https:", "http:", "mailto:", "tel:"].includes(url.protocol) ? href : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedInteger(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function cleanMarks(value: unknown, where: string): LegalMark[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 4) throw new LegalContentError(`Định dạng chữ không hợp lệ (${where}).`);
  const marks: LegalMark[] = [];
  const seen = new Set<string>();
  for (const mark of value) {
    if (!isRecord(mark) || typeof mark.type !== "string" || seen.has(mark.type)) {
      throw new LegalContentError(`Định dạng chữ không hợp lệ (${where}).`);
    }
    seen.add(mark.type);
    if (mark.type === "bold" || mark.type === "italic" || mark.type === "underline") {
      marks.push({ type: mark.type });
    } else if (mark.type === "link") {
      const href = isRecord(mark.attrs) ? safeLegalHref(mark.attrs.href) : null;
      if (!href) throw new LegalContentError(`Liên kết không hợp lệ (${where}). Chỉ dùng https://, mailto:, tel:, đường dẫn bắt đầu bằng / hoặc #mục.`);
      marks.push({ type: "link", attrs: { href } });
    } else {
      throw new LegalContentError(`Định dạng chữ "${mark.type}" không được hỗ trợ (${where}).`);
    }
  }
  return marks.length ? marks : undefined;
}

function cleanAttrs(type: string, attrs: unknown): Record<string, number> | undefined {
  const source = isRecord(attrs) ? attrs : {};
  if (type === "heading") {
    const level = source.level;
    if (!legalHeadingLevels.includes(level as 3 | 4)) throw new LegalContentError("Tiêu đề trong nội dung chỉ dùng cấp 3 hoặc 4.");
    return { level: level as number };
  }
  if (type === "orderedList") {
    const start = boundedInteger(source.start, 1, 1000, 1);
    return start === 1 ? undefined : { start };
  }
  if (type === "tableCell" || type === "tableHeader") {
    const colspan = boundedInteger(source.colspan, 1, 20, 1);
    const rowspan = boundedInteger(source.rowspan, 1, 20, 1);
    return colspan === 1 && rowspan === 1 ? undefined : { colspan, rowspan };
  }
  return undefined;
}

function cleanNode(value: unknown, parent: string, depth: number, budget: { nodes: number }, where: string): LegalNode {
  if (depth > legalContentLimits.depth) throw new LegalContentError(`Nội dung lồng nhau quá sâu (${where}).`);
  if (--budget.nodes < 0) throw new LegalContentError(`Nội dung quá dài (${where}).`);
  if (!isRecord(value) || typeof value.type !== "string") throw new LegalContentError(`Nội dung không hợp lệ (${where}).`);
  const type = value.type;
  if (!(allowedChildren[parent] ?? []).includes(type)) {
    throw new LegalContentError(`Khối "${type}" không được đặt trong "${parent}" (${where}).`);
  }

  if (type === "text") {
    if (typeof value.text !== "string" || !value.text || value.text.length > legalContentLimits.textPerNode) {
      throw new LegalContentError(`Đoạn chữ không hợp lệ (${where}).`);
    }
    const marks = cleanMarks(value.marks, where);
    return marks ? { type, text: value.text, marks } : { type, text: value.text };
  }

  const node: LegalNode = { type };
  const attrs = cleanAttrs(type, value.attrs);
  if (attrs) node.attrs = attrs;
  if (value.content !== undefined) {
    if (!Array.isArray(value.content)) throw new LegalContentError(`Nội dung không hợp lệ (${where}).`);
    if (allowedChildren[type].length === 0 && value.content.length) throw new LegalContentError(`Khối "${type}" không chứa nội dung (${where}).`);
    const children = value.content.map((child) => cleanNode(child, type, depth + 1, budget, where));
    if (children.length) node.content = children;
  }
  return node;
}

function cleanDoc(value: unknown, where: string): LegalDoc {
  if (!isRecord(value) || value.type !== "doc") throw new LegalContentError(`Nội dung không hợp lệ (${where}).`);
  if (value.content !== undefined && !Array.isArray(value.content)) throw new LegalContentError(`Nội dung không hợp lệ (${where}).`);
  const budget = { nodes: legalContentLimits.nodesPerDoc };
  const content = ((value.content as unknown[] | undefined) ?? []).map((child) => cleanNode(child, "doc", 1, budget, where));
  return content.length ? { type: "doc", content } : { type: "doc" };
}

export type LegalContentResult = { ok: true; content: LegalContent } | { ok: false; error: string };

/** Validates untrusted content (from the editor or the database) and returns a whitelisted copy. */
export function validateLegalContent(value: unknown): LegalContentResult {
  try {
    if (!isRecord(value) || !Array.isArray(value.sections)) throw new LegalContentError("Nội dung không hợp lệ.");
    if (value.sections.length > legalContentLimits.sections) {
      throw new LegalContentError(`Tối đa ${legalContentLimits.sections} mục.`);
    }
    const ids = new Set<string>();
    const sections = value.sections.map((section, index): LegalSection => {
      const where = `mục ${index + 1}`;
      if (!isRecord(section)) throw new LegalContentError(`Nội dung không hợp lệ (${where}).`);
      const id = section.id;
      if (typeof id !== "string" || id.length > legalContentLimits.sectionId || !sectionIdPattern.test(id)) {
        throw new LegalContentError(`Mã neo của ${where} chỉ gồm chữ thường không dấu, số và dấu gạch ngang.`);
      }
      if (ids.has(id)) throw new LegalContentError(`Mã neo "${id}" bị trùng (${where}).`);
      ids.add(id);
      const title = typeof section.title === "string" ? section.title.trim() : "";
      if (!title || title.length > legalContentLimits.sectionTitle) {
        throw new LegalContentError(`Tiêu đề ${where} cần từ 1 đến ${legalContentLimits.sectionTitle} ký tự.`);
      }
      return { id, title, body: cleanDoc(section.body, where) };
    });
    const content: LegalContent = { sections };
    if (value.intro !== undefined) content.intro = cleanDoc(value.intro, "phần mở đầu");
    if (new TextEncoder().encode(JSON.stringify(content)).length > legalContentLimits.bytes) {
      throw new LegalContentError("Văn bản quá dài.");
    }
    return { ok: true, content };
  } catch (error) {
    if (error instanceof LegalContentError) return { ok: false, error: error.message };
    throw error;
  }
}

/** A section anchor from its title: "Phạm vi áp dụng" → "pham-vi-ap-dung", made unique against `taken`. */
export function legalSectionId(title: string, taken: Iterable<string> = []) {
  const used = new Set(taken);
  const base = title.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 56).replace(/-+$/, "") || "muc";
  let id = base;
  for (let suffix = 2; used.has(id); suffix += 1) id = `${base}-${suffix}`;
  return id;
}

function nodeText(node: LegalNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  const inner = (node.content ?? []).map(nodeText);
  if (node.type === "tableRow") return inner.join(" | ");
  if (["paragraph", "heading"].includes(node.type)) return inner.join("");
  if (["tableHeader", "tableCell"].includes(node.type)) return inner.join(" ");
  return inner.join("\n");
}

/** Plain text of a document, one block per line: used for comparing versions and for summaries. */
export function legalDocText(doc: LegalDoc | undefined) {
  return (doc?.content ?? []).map((node) => {
    const text = nodeText(node);
    if (node.type === "bulletList" || node.type === "orderedList") return text.split("\n").map((line) => `• ${line}`).join("\n");
    return text;
  }).join("\n");
}
