import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { createDraftSave } from "../src/lib/theme-draft-save.ts";
import { recordThemeChange, stepThemeHistory } from "../src/lib/theme-builder-history.ts";
import { createBuilderBlock, createThemeBlock, pageBuilderRegistry, readThemePages } from "../src/lib/theme-pages.ts";
import { readProperty, replaceSelectedBlock, resolvePropertySelection, writeProperty } from "../src/lib/theme-property-access.ts";

const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./theme-pages" && context.parentURL?.endsWith("/banner-property-schema.ts")) {
      return nextResolve("./theme-pages.ts", context);
    }
    return nextResolve(specifier, context);
  },
});
const { bannerPartTrail, placeBannerPart, propertySchemaFor } = await import("../src/lib/banner-property-schema.ts");
hook.deregister();

const pageId = "11111111-1111-4111-8111-111111111111";
const blockId = "22222222-2222-4222-8222-222222222222";
const neighbor = createBuilderBlock("products", "33333333-3333-4333-8333-333333333333");
const asset = "theme-studio/44444444-4444-4444-8444-444444444444/55555555-5555-4555-8555-555555555555.png";
const page = block => ({ id: pageId, kind: "home", slug: "home", title: "Trang chủ", description: "", visible: true, blocks: [block, neighbor] });
const path = (trail = []) => ({ pageId, blockId, trail });
const context = { device: "desktop", canEdit: true };
const set = (pages, trail, field, value, options = context) =>
  writeProperty(pages, path(trail), field, { kind: "set", value }, options, propertySchemaFor);
const reset = (pages, trail, field) => writeProperty(pages, path(trail), field, { kind: "reset" }, context, propertySchemaFor);

test("stable paths resolve Banner, content container and each Canvas part", () => {
  const pages = [page(createBuilderBlock("hero", blockId))];
  const targets = [
    [[], "hero"], [["content"], "content"], [bannerPartTrail.title, "heading"],
    [bannerPartTrail.body, "description"], [bannerPartTrail.button, "button"], [bannerPartTrail.image, "image"],
  ];
  for (const [trail, expected] of targets) {
    assert.equal(resolvePropertySelection(pages, path(trail), propertySchemaFor)?.node.id, expected);
  }
  assert.equal(resolvePropertySelection(pages, path(["other"]), propertySchemaFor), undefined);
  assert.equal(resolvePropertySelection([], path(bannerPartTrail.title), propertySchemaFor), undefined);
});

test("the shared Inspector renders selected fields and omits unavailable tabs", async () => {
  const target = new URL("../src/components/ui/theme-properties-inspector.tsx", import.meta.url);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === target.href && specifier.startsWith("@/lib/")) {
        return nextResolve(new URL(`../src/lib/${specifier.slice(6)}.ts`, import.meta.url).href, context);
      }
      if (context.parentURL === target.href && specifier.startsWith("@/components/ui/")) {
        return nextResolve(new URL(`../src/components/ui/${specifier.slice(16)}.tsx`, import.meta.url).href, context);
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      // Stylesheets are handled by the bundler in the app; they have no exports to test.
      if (url.endsWith(".css")) return { format: "module", source: "", shortCircuit: true };
      if (url !== target.href && !(url.startsWith(new URL("../src/components/ui/", import.meta.url).href) && url.endsWith(".tsx"))) return nextLoad(url, context);
      const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    },
  });
  try {
    const { default: Inspector } = await import(target.href);
    const initial = [page(createBuilderBlock("hero", blockId))];
    const render = (pages, trail) => {
      const { block, node } = resolvePropertySelection(pages, path(trail), propertySchemaFor);
      return renderToStaticMarkup(createElement(Inspector, { node, context: { ...context, block }, change() {} }));
    };
    const heading = render(initial, bannerPartTrail.title);
    assert.match(heading, /<h3>Tiêu đề<\/h3>/);
    assert.match(heading, /Chào mừng đến cửa hàng/);
    assert.doesNotMatch(heading, /Nâng cao|Đường dẫn nút/);
    assert.match(render(initial, bannerPartTrail.image), /type="file"/);
    assert.match(render(initial, bannerPartTrail.button), /Đường dẫn nút/);
    assert.match(render(set(initial, [], "freeLayout", true), bannerPartTrail.title), /Nâng cao/);
  } finally {
    hooks.deregister();
  }
});

test("Banner edits keep siblings and metadata and always pass the existing manifest validator", () => {
  const initial = [page(createBuilderBlock("hero", blockId))];
  initial[0].meta = { updatedAt: "2026-11-29T00:00:00.000Z" };
  let pages = initial;
  const changes = [
    [bannerPartTrail.title, "title", "Bộ sưu tập mới"], [bannerPartTrail.body, "body", "Gốm thủ công"],
    [bannerPartTrail.button, "button", "Mua ngay"], [bannerPartTrail.button, "href", "/san-pham"],
    [bannerPartTrail.image, "image", asset], [bannerPartTrail.image, "ratio", "4/3"],
    [[], "background", "#1d4ed8"], [[], "maxWidth", 900],
    [bannerPartTrail.button, "text", "#ffffff"], [bannerPartTrail.title, "fontSize", 42],
    [bannerPartTrail.title, "align", "center"], [[], "freeLayout", true],
    [bannerPartTrail.title, "x", 30], [bannerPartTrail.title, "y", 50],
  ];
  for (const [trail, field, value] of changes) {
    pages = set(pages, trail, field, value);
    assert.ok(readThemePages(pages), field);
  }
  const block = pages[0].blocks[0];
  assert.equal(block.image, asset);
  assert.deepEqual(block.builder.freeLayout.desktop.title, { x: 30, y: 50 });
  assert.equal(block.builder.parts.button.appearance.text, "#ffffff");
  assert.equal(block.builder.parts.title.fontSize, 42);
  assert.equal(pages[0].meta, initial[0].meta);
  assert.equal(pages[0].blocks[1], neighbor);
  assert.equal(set(pages, bannerPartTrail.button, "href", "javascript:alert(1)"), pages);
  assert.equal(set(pages, bannerPartTrail.title, "fontSize", 73), pages);
  assert.equal(set(pages, bannerPartTrail.image, "image", "https://invalid.example/a.svg"), pages);
  assert.equal(set(pages, bannerPartTrail.title, "title", "Từ chối", { ...context, canEdit: false }), pages);
  assert.equal(set(pages, bannerPartTrail.title, "title", "Bộ sưu tập mới"), pages);
  assert.equal(reset(pages, bannerPartTrail.image, "image")[0].blocks[0].image, undefined);
  assert.equal(reset(pages, bannerPartTrail.title, "x")[0].blocks[0].builder.freeLayout.desktop.title.y, 50);
});

test("legacy paths preserve old data and reset restores the effective default", () => {
  const initial = [page({ ...createThemeBlock("announcement", blockId), title: "Thông báo cũ", copy: "Nội dung cũ", image: asset })];
  const edited = set(set(initial, [], "copy", "Mô tả mới"), [], "background", "#123456");
  assert.ok(readThemePages(edited));
  const block = edited[0].blocks[0];
  assert.equal(block.title, "Thông báo cũ");
  assert.equal(block.copy, "Mô tả mới");
  assert.equal(block.image, asset);
  assert.equal(block.builder, undefined);
  assert.equal(reset(edited, [], "background")[0].blocks[0].appearance, undefined);
  const selection = resolvePropertySelection(edited, path(), propertySchemaFor);
  const field = selection.node.groups[0].fields.find(field => field.id === "copy");
  assert.deepEqual(readProperty(field, { ...context, block }), {
    stored: "Mô tả mới", defaultValue: "", effective: "Mô tả mới", source: "stored", canReset: true,
  });
  assert.equal(reset(edited, [], "copy")[0].blocks[0].copy, "");
});

test("desktop controls and mobile drag produce independent immutable snapshots", () => {
  const initial = [page(createBuilderBlock("hero", blockId))];
  const titled = set(initial, bannerPartTrail.title, "title", "Mới");
  const sized = set(titled, bannerPartTrail.title, "fontSize", 40);
  const free = set(sized, [], "freeLayout", true);
  const positioned = replaceSelectedBlock(free, path(bannerPartTrail.title),
    block => placeBannerPart(block, "mobile", "title", { x: 32, y: 56 }));
  const desktop = set(positioned, bannerPartTrail.title, "x", 22);
  assert.equal(initial[0].blocks[0].builder.props.title, pageBuilderRegistry.hero.defaultProps.title);
  assert.equal(titled[0].blocks[0].builder.parts, undefined);
  assert.deepEqual(free[0].blocks[0].builder.freeLayout, {});
  assert.equal(positioned[0].blocks[0].builder.freeLayout.desktop, undefined);
  assert.deepEqual(desktop[0].blocks[0].builder.freeLayout.mobile.title, { x: 32, y: 56 });
  assert.ok(readThemePages(desktop));
});

test("ThemeBuilder history groups typing and undoes and redoes size and position separately", () => {
  const initial = [page(createBuilderBlock("hero", blockId))];
  const free = set(initial, [], "freeLayout", true);
  const firstKeystroke = set(free, bannerPartTrail.title, "title", "M");
  const titled = set(firstKeystroke, bannerPartTrail.title, "title", "Mới");
  const sized = set(titled, bannerPartTrail.title, "fontSize", 40);
  const positioned = replaceSelectedBlock(sized, path(bannerPartTrail.title),
    block => placeBannerPart(block, "mobile", "title", { x: 32, y: 56 }));
  let history = { entries: [{ pages: free }], index: 0 };
  const typingSession = {};
  history = recordThemeChange(history, { pages: firstKeystroke }, typingSession);
  history = recordThemeChange(history, { pages: titled }, typingSession);
  history = recordThemeChange(history, { pages: sized }, {});
  history = recordThemeChange(history, { pages: positioned });
  assert.equal(recordThemeChange(history, {}), history);
  for (const [offset, expected] of [[-1, sized], [-1, titled], [-1, free], [1, titled], [1, sized], [1, positioned]]) {
    history = stepThemeHistory(history, offset);
    assert.equal(history.entries[history.index].pages, expected);
  }
});

test("draft snapshot reloads through the existing validator and the shared Banner renderer", async () => {
  const initial = [page(createBuilderBlock("hero", blockId))];
  let pages = set(initial, bannerPartTrail.title, "title", "<em>Tiêu đề mới</em>");
  pages = set(pages, bannerPartTrail.button, "button", "Mua ngay");
  pages = set(pages, bannerPartTrail.button, "href", "/san-pham");
  pages = set(pages, bannerPartTrail.title, "fontSize", 42);
  const draft = createDraftSave(JSON.stringify(initial), 7);
  const snapshot = JSON.stringify(pages);
  let saved;
  assert.equal(await draft.save(snapshot, async revision => {
    assert.equal(revision, 7);
    saved = snapshot;
    return { revision: 8 };
  }), "saved");
  const reloaded = readThemePages(JSON.parse(saved));
  assert.deepEqual(reloaded, pages);
  const { props, parts } = reloaded[0].blocks[0].builder;
  const html = renderToStaticMarkup(pageBuilderRegistry.hero.render(props, { bannerParts: parts }));
  assert.match(html, /&lt;em&gt;Tiêu đề mới&lt;\/em&gt;/);
  assert.match(html, /href="\/san-pham"/);
  assert.match(html, /--banner-font:42px/);
});
