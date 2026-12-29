import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { breadcrumbData, faqData, jsonLdText, landingDescription, organizationData, softwareData } from "../src/lib/seo/structured-data.ts";
import { isStoreSlug, storeSlugInPath } from "../src/lib/seo/store-path.ts";
import { reservedStoreSlugs } from "../src/lib/reserved-store-slugs.ts";

const origin = "https://growdesk.vn";

test("organization: absolute logo, and nothing invented for empty settings", () => {
  const full = organizationData({ name: "GrowDesk", origin, logo: "/logo.png", email: "a@b.vn", phone: "0900", profiles: [null, "https://facebook.com/x"] });
  assert.equal(full.logo, `${origin}/logo.png`);
  assert.deepEqual(full.sameAs, ["https://facebook.com/x"]);
  const empty = organizationData({ name: "GrowDesk", origin, logo: null, email: "", phone: "", profiles: [null] });
  for (const key of ["logo", "email", "telephone", "sameAs"]) assert.ok(!(key in empty), key);
});

test("software offers carry each plan's own price; no offers or ratings without data", () => {
  const data = softwareData("GrowDesk", origin, [{ name: "Gói Cơ bản", price_vnd: 99000, billing_months: 1 }]);
  assert.equal(data.offers[0].price, 99000);
  assert.equal(data.offers[0].priceCurrency, "VND");
  assert.ok(!("offers" in softwareData("GrowDesk", origin, [])));
  assert.ok(!("aggregateRating" in data));
});

test("JSON-LD text cannot close its script tag and stays valid JSON", () => {
  const text = jsonLdText([faqData([{ question: "a", answer: "</script><script>alert(1)</script>" }]), breadcrumbData(origin, "Bảng giá", "/bang-gia")]);
  assert.ok(!text.includes("<"));
  assert.equal(JSON.parse(text)["@graph"][0].mainEntity[0].acceptedAnswer.text, "</script><script>alert(1)</script>");
});

test("the description fits a search result", () => assert.ok(landingDescription.length >= 70 && landingDescription.length <= 160, String(landingDescription.length)));

test("store addresses are told apart from the app's own pages and files", () => {
  assert.equal(storeSlugInPath("/mino"), "mino");
  assert.equal(storeSlugInPath("/mino/"), "mino");
  assert.equal(storeSlugInPath("/mino/track-order"), "mino");
  assert.equal(storeSlugInPath("/mino/pages/gioi-thieu"), "mino");
  for (const path of ["/", "/tinh-nang", "/bang-gia", "/dashboard", "/admin", "/phap-ly", "/login", "/robots.txt", "/sitemap.xml",
    "/google1a2b.html", "/BingSiteAuth.xml", "/_next/x", "/ban/token", "/api/health", "/mino/other", "/customer/orders"]) {
    assert.equal(storeSlugInPath(path), null, path);
  }
  assert.equal(isStoreSlug("quan-an-2"), true);
  for (const slug of ["llms.txt", "Mino", "a--b", "-a", "%C4%83n"]) assert.equal(isStoreSlug(slug), false, slug);
});

test("the reserved names in the code and in the newest migration are the same", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202612290003_reserve_public_page_slugs.sql", import.meta.url), "utf8");
  const names = [...sql.slice(sql.indexOf("array[")).matchAll(/'([a-z0-9-]+)'/g)].map((match) => match[1]);
  assert.deepEqual([...names].sort(), [...reservedStoreSlugs].sort());
});
