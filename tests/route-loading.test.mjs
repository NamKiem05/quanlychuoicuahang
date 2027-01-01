import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { routeSkeleton } from "../src/lib/route-skeletons.ts";

/** Folders with pages below them that have no loading.tsx of their own. */
function missing(folder, found = []) {
  let hasPagesBelow = false;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const child = path.join(folder, entry.name);
    if (missing(child, found).hasPages) hasPagesBelow = true;
  }
  if (hasPagesBelow && !existsSync(path.join(folder, "loading.tsx"))) found.push(folder);
  return { hasPages: hasPagesBelow || existsSync(path.join(folder, "page.tsx")), found };
}

test("moving between pages of one menu group shows a loading frame at once", () => {
  // Without a loading.tsx in the shared folder the old page stays frozen until the server answers.
  for (const root of ["src/app/(merchant)/dashboard", "src/app/admin"]) {
    const gaps = missing(root).found.filter((folder) => !/[\\/](themes|invoices)([\\/]|$)/.test(folder));
    assert.deepEqual(gaps, []);
  }
});

test("the loading frame carries the title of a known page and stays plain for others", () => {
  assert.equal(routeSkeleton("/dashboard/stock/receipts").title, "Nhập kho");
  assert.equal(routeSkeleton("/dashboard/stock/receipts/123").title, undefined);
  assert.equal(routeSkeleton("constructor").title, undefined);
});
