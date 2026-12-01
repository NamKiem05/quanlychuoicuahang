// Unit tests for src/lib/legal/content.ts (Node strips the TS types). Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { legalDocText, legalSectionId, safeLegalHref, validateLegalContent } from "../src/lib/legal/content.ts";

const text = (value, marks) => (marks ? { type: "text", text: value, marks } : { type: "text", text: value });
const paragraph = (...content) => ({ type: "paragraph", content });
const doc = (...content) => ({ type: "doc", content });
const section = (id, title, body = doc(paragraph(text("Nội dung")))) => ({ id, title, body });
const content = (...sections) => ({ sections });
const linkTo = (href) => content(section("a", "A", doc(paragraph(text("bấm", [{ type: "link", attrs: { href } }])))));

test("accepts a normal document and returns an equal clean copy", () => {
  const input = {
    intro: doc(paragraph(text("Mở đầu"))),
    sections: [
      section("pham-vi", "Phạm vi", doc(
        { type: "heading", attrs: { level: 3 }, content: [text("Nhỏ")] },
        paragraph(text("Đậm", [{ type: "bold" }]), text(" và "), text("link", [{ type: "link", attrs: { href: "/phap-ly" } }])),
        { type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("Một"))] }] },
        { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [paragraph(text("Ba"))] }] },
        { type: "blockquote", content: [paragraph(text("Trích"))] },
        { type: "table", content: [{ type: "tableRow", content: [
          { type: "tableHeader", content: [paragraph(text("Cột"))] },
          { type: "tableCell", attrs: { colspan: 2, rowspan: 1 }, content: [paragraph(text("Ô"))] },
        ] }] },
        { type: "horizontalRule" },
      )),
    ],
  };
  const result = validateLegalContent(input);
  assert.equal(result.ok, true);
  assert.deepEqual(result.content, input);
});

test("safeLegalHref allows only anchors, site paths and http(s)/mailto/tel", () => {
  for (const href of ["https://example.com/a?b=1", "http://example.com", "mailto:a@example.com", "tel:+84900000000", "/phap-ly", "/#bang-gia", "#pham-vi"]) {
    assert.equal(safeLegalHref(href), href, href);
  }
  for (const href of ["javascript:alert(1)", "JavaScript:alert(1)", " javascript:alert(1)", "java\nscript:alert(1)", "data:text/html,<b>x</b>",
    "vbscript:x", "//evil.example", "/\\evil.example", "#Bad Id", "#", "", "ftp://example.com", 42, null]) {
    assert.equal(safeLegalHref(href), null, String(href));
  }
});

test("rejects dangerous or unknown links, nodes and marks", () => {
  assert.equal(validateLegalContent(linkTo("javascript:alert(1)")).ok, false);
  assert.equal(validateLegalContent(linkTo("//evil.example")).ok, false);
  const withNode = (node) => content(section("a", "A", doc(node)));
  assert.equal(validateLegalContent(withNode({ type: "html", content: [text("<script>")] })).ok, false);
  assert.equal(validateLegalContent(withNode({ type: "image", attrs: { src: "x" } })).ok, false);
  assert.equal(validateLegalContent(withNode(paragraph(text("x", [{ type: "code" }])))).ok, false);
  assert.equal(validateLegalContent(withNode({ type: "heading", attrs: { level: 1 }, content: [text("H1")] })).ok, false);
  assert.equal(validateLegalContent(withNode(text("text at block level"))).ok, false);
  assert.equal(validateLegalContent(withNode({ type: "horizontalRule", content: [paragraph(text("x"))] })).ok, false);
});

test("drops attributes outside the whitelist", () => {
  const result = validateLegalContent(content(section("a", "A", doc(
    { type: "paragraph", attrs: { class: "x", style: "color:red", onclick: "alert(1)" }, content: [
      text("x", [{ type: "link", attrs: { href: "https://example.com", target: "_self", onclick: "alert(1)", class: "x" } }]),
    ] },
  ))));
  assert.equal(result.ok, true);
  assert.deepEqual(result.content.sections[0].body.content[0], {
    type: "paragraph", content: [text("x", [{ type: "link", attrs: { href: "https://example.com" } }])],
  });
});

test("keeps markup-looking text as plain text", () => {
  const result = validateLegalContent(content(section("a", "A", doc(paragraph(text("<img src=x onerror=alert(1)>"))))));
  assert.equal(result.ok, true);
  assert.equal(result.content.sections[0].body.content[0].content[0].text, "<img src=x onerror=alert(1)>");
});

test("checks section ids, titles and limits", () => {
  assert.equal(validateLegalContent(content(section("a", "A"), section("a", "B"))).ok, false);
  assert.equal(validateLegalContent(content(section("Pham Vi", "A"))).ok, false);
  assert.equal(validateLegalContent(content(section("a", "   "))).ok, false);
  assert.equal(validateLegalContent({ sections: Array.from({ length: 61 }, (_, i) => section(`m${i}`, "M")) }).ok, false);
  let nested = paragraph(text("đáy"));
  for (let level = 0; level < 20; level += 1) nested = { type: "bulletList", content: [{ type: "listItem", content: [level ? nested : paragraph(text("x"))] }] };
  assert.equal(validateLegalContent(content(section("a", "A", doc(nested)))).ok, false);
  assert.equal(validateLegalContent(null).ok, false);
  assert.equal(validateLegalContent({ sections: "x" }).ok, false);
});

test("legalSectionId makes Vietnamese titles into unique anchors", () => {
  assert.equal(legalSectionId("Phạm vi áp dụng"), "pham-vi-ap-dung");
  assert.equal(legalSectionId("Đơn hàng & thanh toán"), "don-hang-thanh-toan");
  assert.equal(legalSectionId("Đơn hàng", ["don-hang"]), "don-hang-2");
  assert.equal(legalSectionId("!!!"), "muc");
  assert.match(legalSectionId("a".repeat(100)), /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
});

test("legalDocText gives one line per block for comparisons", () => {
  const value = doc(
    paragraph(text("Một "), text("hai", [{ type: "bold" }])),
    { type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("A"))] }, { type: "listItem", content: [paragraph(text("B"))] }] },
  );
  assert.equal(legalDocText(value), "Một hai\n• A\n• B");
});
