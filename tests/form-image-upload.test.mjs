import assert from "node:assert/strict";
import { test } from "node:test";
import { hasImageSignature, resolveFormImage } from "../src/lib/form-image-upload.ts";

const bytes = (...values) => new Uint8Array([...values, ...new Array(16).fill(0)]);
const jpeg = bytes(0xff, 0xd8, 0xff, 0xe0);
const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const webp = bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50);

test("only real JPEG, PNG and WebP bytes pass, matching the declared type", () => {
  assert.equal(hasImageSignature(jpeg, "image/jpeg"), true);
  assert.equal(hasImageSignature(png, "image/png"), true);
  assert.equal(hasImageSignature(webp, "image/webp"), true);
  assert.equal(hasImageSignature(png, "image/jpeg"), false);
  assert.equal(hasImageSignature(bytes(0x3c, 0x73, 0x76, 0x67), "image/png"), false);
  assert.equal(hasImageSignature(jpeg, "image/svg+xml"), false);
});

/** Records uploads instead of calling Storage. */
function fakeSupabase(uploadError = null) {
  const uploads = [];
  return {
    uploads,
    storage: { from: () => ({
      upload: async (path) => { uploads.push(path); return { error: uploadError }; },
      getPublicUrl: (path) => ({ data: { publicUrl: "https://x.supabase.co/storage/v1/object/public/product-images/" + path } }),
    }) },
  };
}
const form = (entries) => { const data = new FormData(); for (const [k, v] of entries) data.append(k, v); return data; };

test("without a new file the current photo URL is kept and nothing is uploaded", async () => {
  const supabase = fakeSupabase();
  const result = await resolveFormImage(supabase, form([["image_url", " https://a/b.webp "], ["image_file", new File([], "")]]), "store-1", "");
  assert.deepEqual(result, { ok: true, url: "https://a/b.webp", uploaded: false });
  assert.equal(supabase.uploads.length, 0);
});

test("a valid file is uploaded into the store folder with the prefix", async () => {
  const supabase = fakeSupabase();
  const result = await resolveFormImage(supabase, form([["image_file", new File([webp], "a.webp", { type: "image/webp" })]]), "store-1", "category-");
  assert.equal(result.ok, true);
  assert.equal(result.uploaded, true);
  assert.match(supabase.uploads[0], /^store-1\/category-[0-9a-f-]{36}\.webp$/);
  assert.ok(result.url.endsWith(supabase.uploads[0]));
});

test("wrong type, fake bytes, too large or a failed upload are refused", async () => {
  const supabase = fakeSupabase();
  const file = (parts, type) => form([["image_file", new File(parts, "x", { type })]]);
  assert.deepEqual(await resolveFormImage(supabase, file([jpeg], "image/gif"), "s", ""), { ok: false, reason: "invalid" });
  assert.deepEqual(await resolveFormImage(supabase, file(["<svg/>"], "image/png"), "s", ""), { ok: false, reason: "invalid" });
  assert.deepEqual(await resolveFormImage(supabase, file([jpeg, new Uint8Array(5 * 1024 * 1024)], "image/jpeg"), "s", ""), { ok: false, reason: "invalid" });
  assert.equal(supabase.uploads.length, 0);
  assert.deepEqual(await resolveFormImage(fakeSupabase({ message: "denied" }), file([png], "image/png"), "s", ""), { ok: false, reason: "failed" });
});
