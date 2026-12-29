import assert from "node:assert/strict";
import { test } from "node:test";
import {
  closedRobots, platformRobots, platformSitemapEntries, sitemapXml, storeRobots, storeSitemapEntries,
} from "../src/lib/seo/site-files.ts";

test("platform robots allow the site, keep private areas out and point to its own sitemap", () => {
  const text = platformRobots("https://growdesk.vn");
  assert.match(text, /^User-agent: \*\nAllow: \/\n/);
  for (const path of ["/admin", "/dashboard", "/api/", "/login", "/customer", "/store-host/"]) {
    assert.ok(text.includes(`\nDisallow: ${path}\n`), path);
  }
  assert.ok(!/^Disallow: \/$/m.test(text), "never blocks the whole site");
  assert.ok(!/_next|\.css|\.js/.test(text), "never blocks CSS, JS or images");
  assert.ok(text.endsWith("\nSitemap: https://growdesk.vn/sitemap.xml\n"));
});

test("store robots name that store's own sitemap", () => {
  const text = storeRobots("https://mino.growdesk.vn");
  assert.ok(text.endsWith("\nSitemap: https://mino.growdesk.vn/sitemap.xml\n"));
  assert.ok(text.includes("\nDisallow: /api/\n") && text.includes("\nDisallow: /ban/\n"));
});

test("unknown hosts are closed and carry no sitemap", () => {
  assert.equal(closedRobots(), "User-agent: *\nDisallow: /\n");
});

test("sitemap XML is valid, escaped, https only and without duplicates", () => {
  const xml = sitemapXml([
    { url: "https://a.growdesk.vn/" },
    { url: "https://a.growdesk.vn/" },
    { url: "https://a.growdesk.vn/pages/x?a=1&b=2" },
    { url: "http://a.growdesk.vn/insecure" },
    { url: "https://a.growdesk.vn/pages/dated", lastModified: "2026-12-01T08:00:00+07:00" },
    { url: "https://a.growdesk.vn/pages/bad-date", lastModified: "not a date" },
  ]);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
  assert.equal(xml.match(/<loc>https:\/\/a\.growdesk\.vn\/<\/loc>/g).length, 1);
  assert.ok(xml.includes("<loc>https://a.growdesk.vn/pages/x?a=1&amp;b=2</loc>"));
  assert.ok(!xml.includes("http://a.growdesk.vn/insecure"));
  assert.ok(xml.includes("<lastmod>2026-12-01T01:00:00.000Z</lastmod>"));
  assert.ok(!xml.includes("not a date") && xml.match(/<lastmod>/g).length === 1, "no invented dates");
  assert.equal(sitemapXml([]), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n');
});

test("platform sitemap: landing, legal index dated by the newest document, each document by its own date", () => {
  const entries = platformSitemapEntries("https://growdesk.vn", [
    { slug: "dieu-khoan-su-dung", effective_at: "2026-11-01T00:00:00Z" },
    { slug: "chinh-sach-bao-mat", effective_at: "2026-12-05T00:00:00Z" },
    { slug: "../admin", effective_at: "2026-12-06T00:00:00Z" },
  ]);
  assert.deepEqual(entries.map((entry) => entry.url), [
    "https://growdesk.vn/", "https://growdesk.vn/tinh-nang", "https://growdesk.vn/bang-gia", "https://growdesk.vn/phap-ly",
    "https://growdesk.vn/phap-ly/dieu-khoan-su-dung", "https://growdesk.vn/phap-ly/chinh-sach-bao-mat",
  ]);
  assert.equal(entries[0].lastModified, undefined, "landing page has no real timestamp");
  assert.equal(entries[3].lastModified, "2026-12-05T00:00:00Z");
});

test("store sitemap keeps only indexable published pages, home as /", () => {
  const page = (id, kind, slug, extra = {}) => ({ id, kind, slug, visible: true, ...extra });
  const entries = storeSitemapEntries("https://mino.growdesk.vn", [
    page("h", "home", "trang-chu"),
    page("a", "about", "gioi-thieu"),
    page("c", "contact", "lien-he"),
    page("m", "products", "thuc-don"),
    page("hidden", "custom", "an", { visible: false }),
    page("no", "custom", "khong-index", { meta: { noindex: true } }),
    page("cart", "cart", "gio-hang"),
    page("search", "search", "tim-kiem"),
    page("product", "product", "chi-tiet"),
    page("category", "category", "danh-muc"),
    page("weird", "custom", "Bad Slug"),
  ], "h");
  assert.deepEqual(entries.map((entry) => entry.url), [
    "https://mino.growdesk.vn/",
    "https://mino.growdesk.vn/pages/gioi-thieu",
    "https://mino.growdesk.vn/pages/lien-he",
    "https://mino.growdesk.vn/pages/thuc-don",
  ]);
  assert.ok(entries.every((entry) => entry.url.startsWith("https://mino.growdesk.vn/")), "only this store's host");
});

test("a store whose home page is noindex leaves / out; a store with no theme lists only /", () => {
  const noindexHome = storeSitemapEntries("https://a.growdesk.vn", [{ id: "h", kind: "home", slug: "home", visible: true, meta: { noindex: true } }], "h");
  assert.deepEqual(noindexHome, []);
  assert.deepEqual(storeSitemapEntries("https://a.growdesk.vn", [], null), [{ url: "https://a.growdesk.vn/" }]);
});
