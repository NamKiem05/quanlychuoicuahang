// Tests for src/lib/legal/pdf.ts: what ends up in the PDF of a legal document version.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import pdfmake from "pdfmake";
import robotoFonts from "pdfmake/fonts/Roboto.js";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./content" && context.parentURL?.includes("/src/lib/legal/")) {
      return nextResolve(new URL("../src/lib/legal/content.ts", import.meta.url).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { legalPdfDefinition } = await import(new URL("../src/lib/legal/pdf.ts", import.meta.url).href);
hooks.deregister();

const text = (value, ...marks) => ({ type: "text", text: value, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: "paragraph", content: content.map((item) => (typeof item === "string" ? text(item) : item)) });
const link = (value, href) => text(value, { type: "link", attrs: { href } });
const cell = (value, attrs, type = "tableCell") => ({ type, ...(attrs ? { attrs } : {}), content: [p(value)] });
const row = (...content) => ({ type: "tableRow", content });
const define = (content, extra = {}) => legalPdfDefinition({
  title: "Chính sách bảo mật", status: "Phiên bản 1", footer: "Chân trang", platformName: "GrowDesk", siteUrl: "https://growdesk.vn/",
  content: { sections: [{ id: "muc-mot", title: "Mục một", body: { type: "doc", content } }] }, ...extra,
});
/** Blocks of the only section, after its heading. */
const body = (definition) => definition.content.slice(definition.content.findIndex((item) => item.id === "muc-mot") + 1);

test("sections are numbered like on the page and can be linked to", () => {
  const heading = define([]).content.find((item) => item.id === "muc-mot");
  assert.equal(heading.text, "1. Mục một");
  const [first] = body(define([p(link("mục một", "#muc-mot"), link("mục khác", "#khong-co"))]));
  assert.equal(first.text[0].linkToDestination, "muc-mot");
  assert.equal(first.text[1].linkToDestination, undefined);
});

test("links: site paths get the site address, unsafe targets become plain text", () => {
  const [first] = body(define([p(link("a", "/bang-gia"), link("b", "mailto:a@b.vn"), link("c", "javascript:alert(1)"), link("d", "//evil.example"))]));
  assert.deepEqual(first.text.map((item) => item.link), ["https://growdesk.vn/bang-gia", "mailto:a@b.vn", undefined, undefined]);
  const [local] = body(define([p(link("a", "/bang-gia"))], { siteUrl: "" }));
  assert.equal(local.text[0].link, undefined);
});

test("separated Vietnamese accents are joined", () => {
  const [first] = body(define([p("Điều khoản".normalize("NFD"))]));
  assert.equal(first.text[0].text, "Điều khoản".normalize("NFC"));
});

test("a table with joined cells always has complete rows", () => {
  const [table] = body(define([{ type: "table", content: [
    row(cell("A", { colspan: 2, rowspan: 1 }, "tableHeader"), cell("B", { colspan: 1, rowspan: 9 }, "tableHeader")),
    row(cell("C", { colspan: 1, rowspan: 2 }), cell("D")),
    row(cell("E")),
    row(cell("F")),
  ] }]));
  assert.deepEqual(table.table.body.map((cells) => cells.length), [3, 3, 3, 3]);
  assert.equal(table.table.body[0][2].rowSpan, 4);
  assert.equal(table.table.body[2][1].stack[0].text[0].text, "E");
});

test("unknown nodes are left out", () => {
  assert.deepEqual(body(define([{ type: "image" }, { type: "html", text: "<b>" }])), []);
});

test("only a draft has a watermark and only a notice draws the box", () => {
  assert.equal(define([]).watermark, undefined);
  assert.equal(define([], { watermark: "BẢN NHÁP" }).watermark.text, "BẢN NHÁP");
  assert.equal(JSON.stringify(define([]).content).includes("fff7e0"), false);
  assert.equal(JSON.stringify(define([], { notice: "Chưa có hiệu lực" }).content).includes("Chưa có hiệu lực"), true);
});

test("a long document with every kind of block becomes a real file", async () => {
  pdfmake.setFonts(robotoFonts);
  const long = "Cửa hàng chịu trách nhiệm về nội dung, giá bán và chất lượng món ăn đăng trên trang của mình. ".repeat(6);
  const everything = [
    p("Chữ thường, ", text("đậm", { type: "bold" }), ", ", text("nghiêng", { type: "italic" }), ", ", text("gạch chân", { type: "underline" }), " và ", link("liên kết", "https://growdesk.vn"), ". Phí 99.000₫."),
    { type: "heading", attrs: { level: 3 }, content: [text("Tiêu đề cấp 3")] },
    { type: "bulletList", content: [
      { type: "listItem", content: [p("Ý thứ nhất"), { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [p("Bắt đầu từ ba")] }, { type: "listItem", content: [p("Bốn")] }] }] },
      { type: "listItem", content: [p("Ý thứ hai")] },
    ] },
    { type: "blockquote", content: [p("Đoạn trích dẫn được thụt vào.")] },
    { type: "table", content: [
      row(cell("Loại dữ liệu", null, "tableHeader"), cell("Mục đích", null, "tableHeader"), cell("Thời gian lưu", null, "tableHeader")),
      row(cell("Số điện thoại"), cell("Liên hệ giao hàng"), cell("Đến khi xóa tài khoản", { colspan: 1, rowspan: 2 })),
      row(cell("Địa chỉ"), cell("Giao hàng")),
      row(cell("Ghi chú chung cho cả bảng", { colspan: 3, rowspan: 1 })),
    ] },
    { type: "horizontalRule" },
    { type: "paragraph" },
  ];
  const sections = Array.from({ length: 12 }, (_, index) => ({ id: `muc-${index + 1}`, title: `Quy định số ${index + 1}`, body: { type: "doc", content: index ? [p(long), p(long)] : everything } }));
  const definition = define([], { content: { intro: { type: "doc", content: [p(long)] }, sections }, watermark: "BẢN NHÁP", notice: "Đây là bản nháp, chưa được xuất bản và chưa có hiệu lực." });
  const file = await pdfmake.createPdf(definition).getBuffer();
  assert.equal(file.subarray(0, 5).toString(), "%PDF-");
  assert.ok(file.length > 20_000);
  if (process.env.LEGAL_PDF_SAMPLE) (await import("node:fs")).writeFileSync(process.env.LEGAL_PDF_SAMPLE, file);
});
