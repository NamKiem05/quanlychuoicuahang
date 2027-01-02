import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { safeLegalHref, type LegalContent, type LegalDoc, type LegalNode } from "./content";

/*
 * Layout of a legal document version as a PDF (pdfmake document definition). Draws the same whitelist as
 * render.tsx and nothing else. Pure: the route /admin/legal/<type>/phien-ban/<version>/pdf reads the data
 * and turns the definition into a file.
 */

export type LegalPdfInput = {
  title: string;
  /** One line under the title: version, state and dates. */
  status: string;
  /** Warnings printed in a box above the text: a draft, a replaced version, an archived document. */
  notice?: string;
  watermark?: string;
  /** Left side of the footer on every page. */
  footer: string;
  platformName: string;
  /** Address in front of links such as "/bang-gia"; empty leaves them as plain text. */
  siteUrl: string;
  content: LegalContent;
};

type Context = { siteUrl: string; sectionIds: ReadonlySet<string> };
type Inline = Record<string, unknown> & { text: string };

const ink = "#1b2430";
const muted = "#5b6675";
const rule = "#cfd6df";
const blue = "#1d4ed8";

/** Letters typed as base + accent (NFD, common in text pasted from macOS) are joined: the font draws them as one. */
const clean = (text: string) => text.normalize("NFC");

function linkTarget(value: unknown, context: Context) {
  const href = safeLegalHref(value);
  if (!href) return {};
  if (href.startsWith("#")) return context.sectionIds.has(href.slice(1)) ? { linkToDestination: href.slice(1) } : {};
  if (!href.startsWith("/")) return { link: href };
  return context.siteUrl ? { link: `${context.siteUrl}${href}` } : {};
}

function inlines(nodes: LegalNode[] | undefined, context: Context): Inline[] {
  return (nodes ?? []).flatMap((node): Inline[] => {
    if (node.type === "hardBreak") return [{ text: "\n" }];
    if (node.type !== "text" || !node.text) return [];
    const style: Inline = { text: clean(node.text) };
    for (const mark of node.marks ?? []) {
      if (mark.type === "bold") style.bold = true;
      else if (mark.type === "italic") style.italics = true;
      else if (mark.type === "underline") style.decoration = "underline";
      else if (mark.type === "link") {
        const target = linkTarget(mark.attrs.href, context);
        if (Object.keys(target).length) Object.assign(style, target, { color: blue, decoration: "underline" });
      }
    }
    return [style];
  });
}

/** An empty paragraph keeps its line, as on the page. */
const paragraph = (node: LegalNode, context: Context) => {
  const text = inlines(node.content, context);
  return text.length ? text : [{ text: " " }];
};

function listItem(node: LegalNode, context: Context): Content {
  return { stack: blocks(node.content, context, 2) };
}

function table(node: LegalNode, context: Context): Content[] {
  const rows = (node.content ?? []).filter((row) => row.type === "tableRow");
  const body: (TableCell | undefined)[][] = rows.map(() => []);
  rows.forEach((row, rowIndex) => {
    let column = 0;
    for (const cell of row.content ?? []) {
      while (body[rowIndex][column]) column += 1;
      // A span may not run past the last row or over a cell already taken by a row above.
      const rowSpan = Math.min(cell.attrs?.rowspan ?? 1, rows.length - rowIndex);
      let colSpan = 1;
      while (colSpan < (cell.attrs?.colspan ?? 1) && !body[rowIndex][column + colSpan]) colSpan += 1;
      for (let down = 0; down < rowSpan; down += 1) {
        for (let right = 0; right < colSpan; right += 1) body[rowIndex + down][column + right] = {};
      }
      const header = cell.type === "tableHeader";
      body[rowIndex][column] = {
        stack: blocks(cell.content, context, 2),
        ...(header ? { bold: true, fillColor: "#eef2f7" } : {}),
        ...(rowSpan > 1 ? { rowSpan } : {}),
        ...(colSpan > 1 ? { colSpan } : {}),
      };
      column += colSpan;
    }
  });
  const columns = Math.max(0, ...body.map((row) => row.length));
  if (!columns) return [];
  const full = body.map((row) => Array.from({ length: columns }, (_, index): TableCell => row[index] ?? {}));
  const onlyHeaders = rows[0].content?.every((cell) => cell.type === "tableHeader" && (cell.attrs?.rowspan ?? 1) === 1);
  return [{
    margin: [0, 4, 0, 10],
    fontSize: columns > 5 ? 8 : 9.5,
    table: { headerRows: onlyHeaders && rows.length > 1 ? 1 : 0, widths: Array.from({ length: columns }, () => "*"), body: full },
    layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => rule, vLineColor: () => rule, paddingTop: () => 4, paddingBottom: () => 3 },
  }];
}

/** `gap` is the space under a paragraph: wide in the text, narrow inside lists and tables. */
function blocks(nodes: LegalNode[] | undefined, context: Context, gap: number): Content[] {
  return (nodes ?? []).flatMap((node): Content[] => {
    switch (node.type) {
      case "paragraph": return [{ text: paragraph(node, context) as Content[], margin: [0, 0, 0, gap] }];
      case "heading": return [{
        text: paragraph(node, context) as Content[], bold: true, fontSize: node.attrs?.level === 4 ? 10.5 : 11.5,
        margin: [0, 6, 0, 4], headlineLevel: 2,
      }];
      case "bulletList": return [{ ul: (node.content ?? []).map((item) => listItem(item, context)), margin: [0, 0, 0, gap] }];
      case "orderedList": return [{ ol: (node.content ?? []).map((item) => listItem(item, context)), start: node.attrs?.start ?? 1, margin: [0, 0, 0, gap] }];
      case "blockquote": return [{ stack: blocks(node.content, context, 4), italics: true, color: muted, margin: [18, 2, 18, gap] }];
      case "table": return table(node, context);
      case "horizontalRule": return [{ canvas: [{ type: "line", x1: 0, y1: 0, x2: 483, y2: 0, lineWidth: 0.6, lineColor: rule }], margin: [0, 6, 0, 12] }];
      default: return [];
    }
  });
}

const doc = (value: LegalDoc | undefined, context: Context) => blocks(value?.content, context, 7);

export function legalPdfDefinition(input: LegalPdfInput): TDocumentDefinitions {
  const context: Context = { siteUrl: input.siteUrl.replace(/\/+$/, ""), sectionIds: new Set(input.content.sections.map((section) => section.id)) };
  const title = clean(input.title);
  return {
    pageSize: "A4",
    pageMargins: [56, 56, 56, 60],
    info: { title, author: clean(input.platformName), subject: clean(input.status) },
    defaultStyle: { font: "Roboto", fontSize: 10.5, lineHeight: 1.3, color: ink },
    ...(input.watermark ? { watermark: { text: input.watermark, color: "#64748b", opacity: 0.08, bold: true } } : {}),
    content: [
      { text: clean(input.platformName), color: muted, fontSize: 9.5 },
      { text: title, bold: true, fontSize: 20, lineHeight: 1.15, margin: [0, 4, 0, 4] },
      { text: clean(input.status), color: muted, margin: [0, 0, 0, 14] },
      ...(input.notice ? [{
        table: { widths: ["*"], body: [[{ text: clean(input.notice), fillColor: "#fff7e0", color: "#6b4a00", margin: [4, 3, 4, 2] }]] },
        layout: "noBorders", margin: [0, 0, 0, 14],
      } satisfies Content] : []),
      ...doc(input.content.intro, context),
      ...input.content.sections.flatMap((section, index): Content[] => [
        { text: `${index + 1}. ${clean(section.title)}`, id: section.id, bold: true, fontSize: 13, margin: [0, 10, 0, 5], headlineLevel: 1 },
        ...doc(section.body, context),
      ]),
    ],
    footer: (page: number, pages: number) => ({
      margin: [56, 18, 56, 0], fontSize: 8.5, color: muted,
      columns: [{ text: clean(input.footer), width: "*" }, { text: `Trang ${page}/${pages}`, width: "auto", alignment: "right" }],
    }),
    // A heading never stays alone at the bottom of a page.
    pageBreakBefore: (node, { getFollowingNodesOnPage }) => Boolean(node.headlineLevel) && getFollowingNodesOnPage().length === 0,
  };
}
