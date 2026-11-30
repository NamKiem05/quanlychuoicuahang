import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Stylesheets are bundler concerns; src/lib siblings import without an extension.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/lib/")) return nextResolve(new URL(`../src/lib/${specifier.slice(6)}.ts`, import.meta.url).href, context);
    const sibling = specifier.startsWith("./") && !/\.[a-z]+$/.test(specifier) && context.parentURL?.includes("/src/lib/");
    return nextResolve(sibling ? `${specifier}.ts` : specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".css")) return { format: "module", source: "", shortCircuit: true };
    if (!url.endsWith(".tsx")) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { default: ThemeHeader, themeHeaderProps, usesThemeHeaderLayout } = await import("../src/components/storefront/theme-header.tsx");
const { readThemePages } = await import("../src/lib/theme-pages.ts");
hooks.deregister();

const render = settings => renderToStaticMarkup(createElement(ThemeHeader, {
  settings, brand: "Brand", navigation: createElement("nav", null, "Menu"),
  catalogLink: createElement("a", { href: "?catalog=1" }, "Xem tất cả"), cart: "Cart",
}));

test("a header layout is opt-in; without one the legacy header markup is kept", () => {
  assert.equal(usesThemeHeaderLayout(undefined), false);
  assert.equal(usesThemeHeaderLayout({ logoWidth: 40 }), false);
  assert.equal(usesThemeHeaderLayout({ headerLayout: "inline" }), true);
  // Unset options add no attributes or style values to the legacy header.
  const legacy = themeHeaderProps({ logoWidth: 40 });
  assert.equal(legacy["data-header-border"], undefined);
  assert.equal(legacy["data-header-sticky"], undefined);
  assert.equal(legacy["data-header-colors"], undefined);
});

test("layout, colors, border, sticky and the catalog link are applied", () => {
  const html = render({ headerLayout: "centered", headerBackground: "#112233", headerBorder: false, headerSticky: true, catalogLink: false });
  assert.match(html, /data-header-layout="centered"/);
  assert.match(html, /--theme-header-bg:#112233/);
  assert.match(html, /data-header-border="none"/);
  assert.match(html, /data-header-sticky="true"/);
  assert.doesNotMatch(html, /Xem tất cả/);
  assert.match(html, /<div class="theme-header-menu"><nav>Menu<\/nav><\/div>/);
  assert.match(render({ headerLayout: "inline" }), /Xem tất cả/);
});

test("header options are validated like theme_retail_brand_valid", () => {
  const page = brand => [{ id: "81000000-0000-4000-8000-000000000020", kind: "home", slug: "home", title: "Trang chủ",
    description: "", visible: true, blocks: [], meta: { retailBrand: brand } }];
  assert.ok(readThemePages(page({ headerLayout: "inline", headerBackground: "#ffffff", headerText: "#000000",
    headerBorder: false, catalogLink: false, headerSticky: true })));
  for (const bad of [{ headerLayout: "grid" }, { headerBackground: "white" }, { headerSticky: "yes" }, { catalogLink: 0 }]) {
    assert.equal(readThemePages(page(bad)), null, JSON.stringify(bad));
  }
});

test("unset header options add nothing to the legacy header markup", () => {
  const html = renderToStaticMarkup(createElement("header", { className: "retail-topbar", ...themeHeaderProps(undefined) }, "x"));
  assert.equal(html, '<header class="retail-topbar">x</header>');
});

test("the search slot switches the header to its search layout", () => {
  const html = renderToStaticMarkup(createElement(ThemeHeader, {
    settings: { headerLayout: "centered" }, brand: "B", search: createElement("form", null, "S"), cart: "C",
  }));
  assert.match(html, /data-header-search="true"/);
  assert.match(html, /<div class="theme-header-search"><form>S<\/form><\/div>/);
});
