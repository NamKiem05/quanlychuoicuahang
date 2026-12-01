// Tests for src/lib/legal/render.tsx (what reaches the page) and src/lib/legal/compare.ts.
// Same loader pattern as theme-component-library.test.mjs: TSX is transpiled, "./content" resolves to the .ts file.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const renderUrl = new URL("../src/lib/legal/render.tsx", import.meta.url);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./content" && context.parentURL?.includes("/src/lib/legal/")) {
      return nextResolve(new URL("../src/lib/legal/content.ts", import.meta.url).href, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url !== renderUrl.href) return nextLoad(url, context);
    const source = ts.transpileModule(readFileSync(renderUrl, "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    return { format: "module", source, shortCircuit: true };
  },
});
const { LegalRichText } = await import(renderUrl.href);
const { compareLegalContent } = await import(new URL("../src/lib/legal/compare.ts", import.meta.url).href);
hooks.deregister();

const text = (value, marks) => (marks ? { type: "text", text: value, marks } : { type: "text", text: value });
const paragraph = (...content) => ({ type: "paragraph", content });
const doc = (...content) => ({ type: "doc", content });
const render = (value) => renderToStaticMarkup(createElement(LegalRichText, { doc: value }));

test("renders whitelisted nodes and escapes text", () => {
  const html = render(doc(
    { type: "heading", attrs: { level: 3 }, content: [text("Tiêu đề")] },
    paragraph(text("<script>alert(1)</script>"), text("đậm", [{ type: "bold" }]), text(" nghiêng", [{ type: "italic" }, { type: "underline" }])),
    { type: "orderedList", attrs: { start: 2 }, content: [{ type: "listItem", content: [paragraph(text("Hai"))] }] },
    { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", attrs: { colspan: 2 }, content: [paragraph(text("A"))] }] }] },
  ));
  assert.match(html, /<h3>Tiêu đề<\/h3>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /<strong>đậm<\/strong>/);
  assert.match(html, /<u><em> nghiêng<\/em><\/u>/);
  assert.match(html, /<ol start="2">/);
  assert.match(html, /<th scope="col" colSpan="2">|<th scope="col" colspan="2">/);
});

test("drops unknown nodes and never renders an unsafe link", () => {
  const html = render(doc(
    { type: "html", content: [text("<img src=x onerror=alert(1)>")] },
    { type: "image", attrs: { src: "javascript:alert(1)" } },
    paragraph(
      text("xấu", [{ type: "link", attrs: { href: "javascript:alert(1)" } }]),
      text("ngoài", [{ type: "link", attrs: { href: "https://example.com" } }]),
      text("trong", [{ type: "link", attrs: { href: "/phap-ly" } }]),
    ),
    { type: "heading", attrs: { level: 1 }, content: [text("H1 bị hạ cấp")] },
  ));
  assert.doesNotMatch(html, /javascript:/i);
  assert.doesNotMatch(html, /<img|onerror/);
  assert.match(html, /<p>xấu<a href="https:/);
  assert.match(html, /<a href="https:\/\/example.com" target="_blank" rel="noopener noreferrer nofollow">ngoài<\/a>/);
  assert.match(html, /<a href="\/phap-ly">trong<\/a>/);
  assert.doesNotMatch(html, /<h1/);
  assert.match(html, /<h3>H1 bị hạ cấp<\/h3>/);
});

const section = (id, title, words) => ({ id, title, body: doc(paragraph(text(words))) });

test("compares sections by anchor: added, removed, changed, moved and unchanged", () => {
  const before = { sections: [section("a", "A", "một hai ba"), section("b", "B", "giữ nguyên"), section("c", "C", "bị xóa"), section("d", "D", "di chuyển")] };
  const after = { sections: [section("a", "A mới", "một bốn ba"), section("d", "D", "di chuyển"), section("b", "B", "giữ nguyên"), section("e", "E", "thêm vào")] };
  const result = compareLegalContent(before, after);
  const byId = Object.fromEntries(result.sections.map((item) => [item.id, item]));
  assert.equal(byId.a.status, "changed");
  assert.ok(byId.a.titleChanges.some((part) => part.added && part.value.includes("mới")));
  assert.ok(byId.a.bodyChanges.some((part) => part.removed && part.value === "hai"));
  assert.ok(byId.a.bodyChanges.some((part) => part.added && part.value === "bốn"));
  assert.equal(byId.c.status, "removed");
  assert.equal(byId.e.status, "added");
  assert.equal(byId.d.moved, true);
  assert.equal(byId.d.status, "changed");
  assert.deepEqual(result.counts, { added: 1, removed: 1, changed: 3, unchanged: 0 });
  assert.equal(result.intro, null);
});

test("identical versions have no changes", () => {
  const content = { intro: doc(paragraph(text("Mở đầu"))), sections: [section("a", "A", "x"), section("b", "B", "y")] };
  const result = compareLegalContent(content, structuredClone(content));
  assert.deepEqual(result.counts, { added: 0, removed: 0, changed: 0, unchanged: 2 });
  assert.equal(result.intro, null);
});
