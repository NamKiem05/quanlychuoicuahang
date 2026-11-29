import assert from "node:assert/strict";
import { test } from "node:test";
import { blockAppearanceStyle } from "../src/lib/theme-pages.ts";

const image = "theme-studio/81000000-0000-4000-8000-000000000001/81000000-0000-4000-8000-000000000002.webp";

test("base appearance keys stay CSS variables so each element type maps them itself", () => {
  assert.deepEqual(blockAppearanceStyle({ background: "#112233", padding: 12, radius: 4 }), {
    "--builder-background": "#112233", "--builder-padding": "12px", "--builder-radius": "4px",
  });
});

test("extended options produce concrete styles only for the keys that are set", () => {
  const style = blockAppearanceStyle({
    marginTop: 24, marginBottom: 0, paddingY: 32, paddingX: 16, textAlign: "center", textSize: "lg",
    borderWidth: 2, borderColor: "#ff0000", shadow: "md",
  });
  assert.equal(style.marginBlockStart, "24px");
  assert.equal(style.marginBlockEnd, "0px");
  assert.equal(style.paddingBlock, "32px");
  assert.equal(style.paddingInline, "16px");
  assert.equal(style.textAlign, "center");
  assert.equal(style.fontSize, "1.2em");
  assert.equal(style.border, "2px solid #ff0000");
  assert.match(style.boxShadow, /^0 6px 18px/);
  // Unset options must not emit properties that would override theme or template CSS.
  const plain = blockAppearanceStyle({ background: "#ffffff" });
  for (const key of ["border", "boxShadow", "textAlign", "fontSize", "marginBlockStart", "backgroundImage"]) {
    assert.equal(Object.hasOwn(plain, key), false, key);
  }
  assert.equal(Object.hasOwn(blockAppearanceStyle({ textSize: "md" }), "fontSize"), false);
  assert.equal(Object.hasOwn(blockAppearanceStyle({ borderWidth: 0 }), "border"), false);
});

test("background image resolves the storage key and layers the overlay above it", t => {
  t.after(() => { delete process.env.NEXT_PUBLIC_SUPABASE_URL; });
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co/";
  const style = blockAppearanceStyle({ backgroundImage: image, overlay: 40, backgroundFit: "contain" });
  assert.equal(style.backgroundImage,
    `linear-gradient(rgb(0 0 0 / 0.4), rgb(0 0 0 / 0.4)), url("https://example.supabase.co/storage/v1/object/public/platform-assets/${image}")`);
  assert.equal(style.backgroundSize, "contain");
  assert.equal(blockAppearanceStyle({ backgroundImage: image }).backgroundSize, "cover");
});

test("invalid appearance is rejected as a whole, matching theme_block_appearance_valid", () => {
  for (const bad of [
    { marginTop: 161 }, { paddingX: -1 }, { borderWidth: 2.5 }, { overlay: 90 },
    { textAlign: "justify" }, { textSize: "xl" }, { shadow: "huge" }, { backgroundFit: "fill" },
    { borderColor: "red" }, { backgroundImage: "https://evil.example/x.png" }, { backgroundImage: "theme-studio/../x.png" },
    { unknown: 1 },
  ]) assert.equal(blockAppearanceStyle(bad), undefined, JSON.stringify(bad));
});

test("readBlockAppearance returns a validated copy for templates, or null", async () => {
  const { readBlockAppearance } = await import("../src/lib/theme-pages.ts");
  const source = { background: "#ffffff", marginTop: 16, shadow: "sm" };
  const copy = readBlockAppearance(source);
  assert.deepEqual(copy, source);
  assert.notEqual(copy, source);
  assert.equal(readBlockAppearance({ marginTop: 999 }), null);
  assert.equal(readBlockAppearance(null), null);
  assert.equal(readBlockAppearance(["background"]), null);
});
