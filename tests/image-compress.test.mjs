import assert from "node:assert/strict";
import { test } from "node:test";
import { fitWithin, formatBytes, maxUploadBytes, pickUpload } from "../src/lib/image-compress.ts";

const blob = (size, type) => new Blob([new Uint8Array(size)], { type });

test("photos are scaled down to fit the longest side, keeping the ratio, never enlarged", () => {
  assert.deepEqual(fitWithin(4000, 3000, 1200), { width: 1200, height: 900, resized: true });
  assert.deepEqual(fitWithin(3000, 4000, 1200), { width: 900, height: 1200, resized: true });
  assert.deepEqual(fitWithin(800, 600, 1200), { width: 800, height: 600, resized: false });
  assert.deepEqual(fitWithin(1200, 1200, 1200), { width: 1200, height: 1200, resized: false });
  assert.deepEqual(fitWithin(10000, 10, 1920), { width: 1920, height: 2, resized: true });
});

test("the re-encoded file is used when the photo was resized or it is smaller", () => {
  const original = blob(3_000_000, "image/jpeg");
  const encoded = blob(200_000, "image/webp");
  assert.deepEqual(pickUpload(original, encoded, true), { blob: encoded, type: "image/webp", extension: "webp", compressed: true });
  assert.equal(pickUpload(original, encoded, false)?.blob, encoded);
});

test("a small original is kept when re-encoding does not make it smaller", () => {
  const original = blob(50_000, "image/png");
  const choice = pickUpload(original, blob(80_000, "image/webp"), false);
  assert.deepEqual(choice, { blob: original, type: "image/png", extension: "png", compressed: false });
});

test("when the browser cannot compress, the original is used only within the 5 MB bucket limit", () => {
  assert.equal(pickUpload(blob(1_000_000, "image/jpeg"), null, false)?.compressed, false);
  assert.equal(pickUpload(blob(maxUploadBytes + 1, "image/jpeg"), null, false), null);
  assert.equal(pickUpload(blob(maxUploadBytes + 1, "image/jpeg"), blob(maxUploadBytes + 1, "image/webp"), true), null);
});

test("an encoded result of an unexpected type is never uploaded", () => {
  const original = blob(1_000_000, "image/jpeg");
  assert.equal(pickUpload(original, blob(10_000, "image/gif"), true)?.blob, original);
  assert.equal(pickUpload(blob(1_000, "image/gif"), null, false), null);
});

test("sizes are written the Vietnamese way", () => {
  assert.equal(formatBytes(3 * 1024 * 1024), "3,0 MB");
  assert.equal(formatBytes(180 * 1024), "180 KB");
  assert.equal(formatBytes(10), "1 KB");
});
