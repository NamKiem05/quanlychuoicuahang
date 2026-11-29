import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { bannerPosition, blockCompatible, builderDefinition, cartProductsPercent, clampBannerCoordinate, createBuilderBlock, pageBuilderRegistry, readablePublicThemePages, readThemePages, resolveRetailMenu } from "../src/lib/theme-pages.ts";

const pageId = "81000000-0000-4000-8000-000000000001";
const blockId = "81000000-0000-4000-8000-000000000002";
const page = {
  id: pageId, kind: "custom", slug: "bao-hanh", title: "Bảo hành",
  description: "Thông tin bảo hành", visible: true,
  blocks: [{ id: blockId, kind: "announcement", title: "Lưu ý", copy: "Giữ chứng từ", limit: 6, hidden: false }],
};

test("free banner coordinates are independent by device, bounded and rendered", () => {
  const block = createBuilderBlock("hero", blockId);
  const freeLayout = { desktop: { title: { x: 23, y: 32 } }, mobile: { title: { x: 70, y: 45 } } };
  const withLayout = freeLayout => [{ ...page, blocks: [{ ...block, builder: { ...block.builder, freeLayout } }] }];
  assert.deepEqual(readThemePages(withLayout(freeLayout)), withLayout(freeLayout));
  assert.deepEqual(bannerPosition(freeLayout, "title", "mobile"), { x: 70, y: 45 });
  assert.equal(clampBannerCoordinate(102), 100);
  assert.equal(clampBannerCoordinate(-1), 0);
  for (const layout of [{ tablet: {} }, { desktop: { title: { x: 101, y: 10 } } }, { mobile: { button: { x: 22 } } }]) {
    assert.equal(readThemePages(withLayout(layout)), null);
  }
  const html = renderToStaticMarkup(builderDefinition("hero").render(block.builder.props, {
    brand: "GrowDesk", navigation: [], products: () => null, bannerFreeLayout: freeLayout,
  }));
  assert.match(html, /data-banner-free="true"/);
  assert.match(html, /--banner-desktop-x:23%;--banner-desktop-y:32%;--banner-mobile-x:70%;--banner-mobile-y:45%/);
});

test("retail navigation resolves only visible pages and store categories", () => {
  const home = { ...page, id: "81000000-0000-4000-8000-000000000010", kind: "home", slug: "home", blocks: [] };
  const custom = { ...page };
  const category = { id: "cat+1", name: "Giày" };
  const make = (suffix, kind, target) => ({ id: `81000000-0000-4000-8000-00000000002${suffix}`, kind, target, label: `Mục ${suffix}` });
  const menu = { mode: "custom", links: [make(1, "page", custom.id), make(2, "category", "Giày"), { ...make(3, "page", home.id), hidden: true }, make(4, "external", "https://example.com")] };
  assert.ok(readThemePages([{ ...home, meta: { retailMenu: menu } }, custom]));
  assert.deepEqual(resolveRetailMenu(menu, [home, custom], [category], "/shop", { categoryId: category.id }), [
    { label: "Mục 1", href: `/shop/pages/${custom.slug}`, active: false },
    { label: "Mục 2", href: "/shop?category=cat%2B1", active: true },
    { label: "Mục 4", href: "https://example.com" },
  ]);
  const hidden = { ...custom, visible: false };
  assert.deepEqual(resolveRetailMenu({ mode: "auto", links: [] }, [home, hidden], [], "", { pageId: home.id }), [
    { label: "Trang chủ", href: "/", active: true },
  ]);
  assert.equal(resolveRetailMenu({ mode: "auto", links: [] }, [home], [], "/shop", { pageId: home.id, secondaryView: true })[0].active, false);
  assert.equal(readThemePages([{ ...home, meta: { retailMenu: { ...menu, links: [make(1, "external", "javascript:alert(1)")] } } }]), null);
});

test("retail header brand stores only logo and name presentation", () => {
  const home = { ...page, kind: "home", slug: "home" };
  const brand = { logoWidth: 64, gap: 18, nameSize: 26, align: "center", nameColor: "#2255aa", showName: false };
  const valid = { ...home, meta: { retailBrand: brand } };
  assert.deepEqual(readThemePages([valid]), [valid]);
  assert.equal(readThemePages([{ ...page, meta: valid.meta }]), null);
  for (const retailBrand of [{ logoUrl: "https://example.com/x" }, { name: "Custom" }, { logoWidth: 97 }, { nameColor: "red" }, { showName: "false" }]) {
    assert.equal(readThemePages([{ ...home, meta: { retailBrand } }]), null);
  }
});

test("retail header cart stores presentation but cannot supply a cart count", () => {
  const home = { ...page, kind: "home", slug: "home" };
  const retailCartIcon = { iconSize: 30, iconColor: "#245cc7", badgeColor: "#103a8b", badgeText: "#ffffff", badgeStyle: "square", showLabel: false };
  const valid = { ...home, meta: { retailCartIcon } };
  assert.deepEqual(readThemePages([valid]), [valid]);
  assert.equal(readThemePages([{ ...page, meta: valid.meta }]), null);
  for (const retailCartIcon of [{ count: 99 }, { iconSize: 37 }, { badgeColor: "red" }, { badgeStyle: "hexagon" }]) {
    assert.equal(readThemePages([{ ...home, meta: { retailCartIcon } }]), null);
  }
});

test("every page builder definition produces a valid saved block", () => {
  for (const type of Object.keys(pageBuilderRegistry)) {
    const next = { ...page, blocks: [createBuilderBlock(type, blockId)] };
    assert.deepEqual(readThemePages(JSON.parse(JSON.stringify([next]))), [next]);
  }
});

test("page columns and sidebar placement round trip without altering the one-column schema", () => {
  const sidebar = { ...createBuilderBlock("sidebar", blockId), region: "sidebar" };
  for (const columns of ["sidebar-left", "sidebar-right"]) {
    const next = { ...page, meta: { columns }, blocks: [sidebar] };
    assert.deepEqual(readThemePages([next]), [next]);
    assert.equal(readThemePages([{ ...next, kind: "cart", slug: "cart" }]), null);
  }
  assert.deepEqual(readThemePages([{ ...page, blocks: [sidebar] }]), [{ ...page, blocks: [sidebar] }]);
  assert.equal(readThemePages([{ ...page, meta: { columns: "sidebar-center" } }]), null);
  assert.equal(readThemePages([{ ...page, blocks: [{ ...sidebar, region: "other" }] }]), null);
});

test("appearance stays in the saved manifest and rejects values outside the design schema", () => {
  const cart = { ...page, kind: "cart", slug: "cart", meta: { cart: { columns: "70-30", summary: { background: "#f3f2ff" }, list: { radius: 8 }, labels: { checkout: "Tiếp tục" } } } };
  const block = { ...page.blocks[0], appearance: { maxWidth: 640, minHeight: 120, radius: 8, padding: 0, button: "#5741d9" } };
  assert.deepEqual(readThemePages([{ ...cart, blocks: [block] }]), [{ ...cart, blocks: [block] }]);
  assert.equal(readThemePages([{ ...page, meta: cart.meta }]), null);
  assert.equal(readThemePages([{ ...cart, meta: { cart: { columns: "90-10" } } }]), null);
  assert.equal(cartProductsPercent("70-30"), 70);
  assert.equal(cartProductsPercent(67), 67);
  const custom = { ...cart, meta: { cart: { columns: 67 } } };
  assert.deepEqual(readThemePages([custom]), [custom]);
  for (const columns of [49, 76, 66.5]) assert.equal(readThemePages([{ ...cart, meta: { cart: { columns } } }]), null);
  const checkout = { payment: { title: "Cách thanh toán", appearance: { radius: 8, background: "#eeeeee" } } };
  const checkoutPage = { ...cart, meta: { cart: { checkout } } };
  assert.deepEqual(readThemePages([checkoutPage]), [checkoutPage]);
  for (const checkout of [{ total: { title: "0 đ" } }, { summary: { amount: 0 } }, { contact: { appearance: { text: "red" } } }]) {
    assert.equal(readThemePages([{ ...cart, meta: { cart: { checkout } } }]), null);
  }
  assert.equal(readThemePages([{ ...cart, meta: { cart: { labels: { checkout: "   " } } } }]), null);
  assert.equal(readThemePages([{ ...cart, meta: { cart: { labels: { price: "0 đ" } } } }]), null);
  for (const appearance of [{ padding: -1 }, { maxWidth: 2000 }, { radius: 2.5 }, { text: "var(--color)" }, { background: "url(/image)" }]) {
    assert.equal(readThemePages([{ ...page, blocks: [{ ...block, appearance }] }]), null);
  }
});

test("page builder rejects unsafe URLs, foreign fields and values outside the schema", () => {
  const banner = createBuilderBlock("hero", blockId);
  const products = createBuilderBlock("products", blockId);
  for (const props of [
    { ...banner.builder.props, href: "javascript:alert(1)" },
    { ...banner.builder.props, href: "//example.com" },
    { ...banner.builder.props, href: "/\\example.com" },
    { ...banner.builder.props, html: "<p>unregistered</p>" },
  ]) {
    const next = { ...page, blocks: [{ ...banner, builder: { type: "hero", props } }] };
    assert.equal(readThemePages([next]), null);
    assert.deepEqual(readablePublicThemePages([next]), [{ ...next, blocks: [] }]);
  }
  products.builder.props.limit = 13;
  assert.equal(readThemePages([{ ...page, blocks: [products] }]), null);
});

test("shared page builder renderer escapes text and omits invalid links", () => {
  const props = { ...builderDefinition("hero").defaultProps, title: "<img src=x onerror=alert(1)>", button: "Mua", href: "javascript:alert(1)" };
  const view = renderToStaticMarkup(builderDefinition("hero").render(props, { brand: "GrowDesk", navigation: [], products: () => null }));
  assert.match(view, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(view, /<img|href=/);
});

test("banner supports independently styled parts and validates them before saving", () => {
  const block = createBuilderBlock("hero", blockId);
  const parts = { title: { align: "center", fontSize: 42 }, image: { ratio: "16/9" }, button: { appearance: { button: "#4338ca" } } };
  const next = { ...page, blocks: [{ ...block, builder: { ...block.builder, parts } }] };
  assert.deepEqual(readThemePages([next]), [next]);
  const html = renderToStaticMarkup(builderDefinition("hero").render({
    ...block.builder.props, button: "Mua", href: "/pages/products",
  }, { brand: "GrowDesk", navigation: [], products: () => null, bannerParts: parts }));
  assert.match(html, /data-banner-part="title"[^>]*--banner-font:42px/);
  assert.match(html, /data-banner-part="button"[^>]*--builder-button:#4338ca/);
  for (const parts of [{ image: { fontSize: 24 } }, { title: { fontSize: 73 } }, { button: { appearance: { text: "red" } } }]) {
    assert.equal(readThemePages([{ ...page, blocks: [{ ...block, builder: { ...block.builder, parts } }] }]), null);
  }
});

test("product card style accepts presentation fields and protects product data", () => {
  const block = createBuilderBlock("products", blockId);
  const card = { image: { ratio: "4/3" }, badge: { hidden: true }, price: { fontSize: 18 } };
  const next = { ...page, blocks: [{ ...block, builder: { ...block.builder, card } }] };
  assert.deepEqual(readThemePages([next]), [next]);
  for (const card of [{ price: { hidden: true } }, { price: { value: 0 } }, { image: { ratio: "20/1" } }, { name: { text: "Tên giả" } }]) {
    assert.equal(readThemePages([{ ...page, blocks: [{ ...block, builder: { ...block.builder, card } }] }]), null);
  }
});

test("product grid stores device columns and validates bounds", () => {
  const block = createBuilderBlock("products", blockId);
  const withGrid = grid => [{ ...page, blocks: [{ ...block, builder: { ...block.builder, grid } }] }];
  const valid = withGrid({ desktop: 6, mobile: 1, gap: 0 });
  assert.deepEqual(readThemePages(valid), valid);
  for (const grid of [{ desktop: 7 }, { mobile: 4 }, { gap: -1 }, { gap: 3.5 }, { custom: 1 }]) {
    assert.equal(readThemePages(withGrid(grid)), null);
  }
});

test("product detail appearance belongs to product pages and cannot change catalog values", () => {
  const detail = { gallery: { ratio: "4/3", position: "right", fit: "contain" }, purchase: { titleSize: 30, priceSize: 22, options: "stack", appearance: { radius: 8 }, buttons: { button: "#4338ca", padding: 12 } } };
  const product = { ...page, kind: "product", slug: "product", meta: { detail } };
  assert.deepEqual(readThemePages([product]), [product]);
  assert.equal(readThemePages([{ ...page, meta: { detail } }]), null);
  for (const detail of [{ gallery: { ratio: "1/0" } }, { purchase: { price: 0 } }, { purchase: { titleSize: 90 } }, { purchase: { buttons: { button: "red" } } }]) {
    assert.equal(readThemePages([{ ...product, meta: { detail } }]), null);
  }
});

test("product detail content controls accept display settings and reject fabricated reviews", () => {
  const content = { reviewsFirst: true, description: { title: "Giới thiệu", fontSize: 19 }, reviews: { limit: 3, rating: "score" } };
  const product = { ...page, kind: "product", slug: "product", meta: { detail: { content } } };
  assert.deepEqual(readThemePages([product]), [product]);
  for (const content of [{ reviews: { limit: 11 } }, { description: { fontSize: 40 } }, { reviews: { rating: "10" } }, { reviews: { body: "Giả" } }, { reviewsFirst: "true" }]) {
    assert.equal(readThemePages([{ ...product, meta: { detail: { content } } }]), null);
  }
});

test("accepts a structured page and preserves stable component IDs", () => {
  assert.deepEqual(readThemePages([page]), [page]);
  assert.deepEqual(readThemePages([]), []);
});
test("rejects duplicate IDs, slugs and reserved routes", () => {
  assert.equal(readThemePages([page, page]), null);
  assert.equal(readThemePages([{ ...page, slug: "checkout/pay" }]), null);
  assert.equal(readThemePages([{ ...page, slug: "cart" }]), null);
  assert.equal(readThemePages([{ ...page, blocks: [{ ...page.blocks[0], id: pageId }] }]), null);
});
test("protects system page visibility and rejects unregistered code", () => {
  assert.equal(readThemePages([{ ...page, kind: "cart", slug: "cart", visible: false }]), null);
  assert.equal(readThemePages([{ ...page, blocks: [{ ...page.blocks[0], kind: "script" }] }]), null);
  assert.equal(readThemePages([{ ...page, blocks: [{ ...page.blocks[0], limit: 90 }] }]), null);
});
test("filters industry components separately from shared components", () => {
  assert.equal(blockCompatible("food_menu", "fashion"), false);
  assert.equal(blockCompatible("food_menu", "food"), true);
  assert.equal(blockCompatible("new_arrivals", "fashion"), true);
});
