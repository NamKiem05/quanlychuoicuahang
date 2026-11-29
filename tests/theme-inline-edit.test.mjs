import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { blockAppearanceStyle, builderDefinition } from "../src/lib/theme-pages.ts";

const context = { brand: "Cửa hàng", navigation: [], products: () => null };
const render = (type, props, extra = {}) =>
  renderToStaticMarkup(builderDefinition(type).render({ ...builderDefinition(type).defaultProps, ...props }, { ...context, ...extra }));
const editText = (key, value, tag) => createElement(tag, { key, "data-edit": key }, value);

test("storefront markup is unchanged when no inline editor is given", () => {
  assert.equal(render("text", { title: "Giới thiệu", body: "Nội dung" }), "<div><h2>Giới thiệu</h2><p>Nội dung</p></div>");
  assert.equal(render("cta", { title: "Mua ngay" }), '<div class="builder-block-banner"><h2>Mua ngay</h2></div>');
  // Empty highlight items and empty custom text stay hidden on the storefront.
  assert.equal(render("highlights", { title: "Vì sao chọn", first: "Nhanh" }),
    '<div><h2>Vì sao chọn</h2><ul class="builder-block-highlights"><li>Nhanh</li></ul></div>');
  assert.equal(render("custom", { title: "", body: "" }), '<div class="builder-block-custom"></div>');
});

test("the Studio gets editable text, including empty fields so they can be filled in", () => {
  assert.equal(render("text", { title: "A", body: "" }, { editText }),
    '<div><h2 data-edit="title">A</h2><p data-edit="body"></p></div>');
  assert.equal(render("highlights", { title: "T", first: "Nhanh" }, { editText }),
    '<div><h2 data-edit="title">T</h2><ul class="builder-block-highlights"><li data-edit="first">Nhanh</li><li data-edit="second"></li><li data-edit="third"></li></ul></div>');
  assert.match(render("custom", {}, { editText }), /data-edit="title".*data-edit="body"/);
});

test("device visibility is a valid appearance key that adds no inline style", () => {
  assert.deepEqual(blockAppearanceStyle({ hideOn: "mobile" }), {});
  assert.deepEqual(blockAppearanceStyle({ hideOn: "desktop" }), {});
  assert.equal(blockAppearanceStyle({ hideOn: "tablet" }), undefined);
});
