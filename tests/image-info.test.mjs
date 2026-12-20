import assert from "node:assert/strict";
import { test } from "node:test";
import { bannerImageProblem, categoryImageProblem, imageInfo } from "../src/lib/image-info.ts";

function png(width, height) {
  const b = new Uint8Array(33);
  b.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}

function jpeg(width, height) {
  // SOI, an APP0 segment, then a baseline SOF0 with the size.
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, 0xff, 0xd9]);
}

function webp(width, height) {
  const b = new Uint8Array(30);
  b.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  b.set([..."WEBPVP8X"].map((c) => c.charCodeAt(0)), 8);
  const w = width - 1, h = height - 1;
  b.set([w & 255, (w >> 8) & 255, (w >> 16) & 255, h & 255, (h >> 8) & 255, (h >> 16) & 255], 24);
  return b;
}

test("reads format and size from the bytes", () => {
  assert.deepEqual(imageInfo(png(1600, 800)), { type: "image/png", ext: "png", width: 1600, height: 800 });
  assert.deepEqual(imageInfo(jpeg(1200, 500)), { type: "image/jpeg", ext: "jpg", width: 1200, height: 500 });
  assert.deepEqual(imageInfo(webp(1000, 400)), { type: "image/webp", ext: "webp", width: 1000, height: 400 });
});

test("rejects files that only claim to be images", () => {
  assert.equal(imageInfo(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>")), null);
  assert.equal(imageInfo(new TextEncoder().encode("GIF89a.......................")), null);
  assert.equal(imageInfo(new Uint8Array([0xff, 0xd8, 0xff])), null);
  assert.equal(imageInfo(new Uint8Array(0)), null);
});

test("banner rules: size, minimum pixels, landscape ratio", () => {
  assert.equal(bannerImageProblem(imageInfo(png(1600, 800)), 300_000), null);
  assert.equal(bannerImageProblem(imageInfo(png(1600, 800)), 3 * 1024 * 1024), null);
  assert.match(bannerImageProblem(imageInfo(png(1600, 800)), 3 * 1024 * 1024 + 1), /3 MB/);
  assert.match(bannerImageProblem(null, 1000), /PNG, JPG hoặc WebP/);
  assert.match(bannerImageProblem(imageInfo(png(600, 300)), 1000), /800 px/);
  assert.match(bannerImageProblem(imageInfo(png(1000, 1000)), 1000), /ảnh ngang/);
  assert.match(bannerImageProblem(imageInfo(png(3000, 500)), 1000), /4:1/);
});

test("Category thumbnails accept small square images without relaxing banner rules", () => {
  const square = imageInfo(png(256, 256));
  assert.equal(categoryImageProblem(square, 2048), null);
  assert.ok(bannerImageProblem(square, 2048));
  assert.ok(categoryImageProblem(null, 2048));
  assert.equal(categoryImageProblem(square, 3 * 1024 * 1024), null);
  assert.match(categoryImageProblem(square, 3 * 1024 * 1024 + 1), /3 MB/);
  assert.ok(categoryImageProblem(imageInfo(png(4097, 512)), 2048));
});
