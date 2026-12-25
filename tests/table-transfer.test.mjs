import assert from "node:assert/strict";
import { test } from "node:test";
import { tableTransferNote } from "../src/lib/table-transfer.ts";

const at = new Date("2026-12-25T16:49:00Z"); // 23:49 in Vietnam

test("table name without marks, the Vietnam time, short and bank-safe", () => {
  assert.equal(tableTransferNote("Bàn 1", at), "BAN 1 2349");
  assert.equal(tableTransferNote("Sân vườn - Đôi 12", at), "BAN SAN VUON DOI 12 2349");
  assert.equal(tableTransferNote("!!!", at), "BAN TAI QUAN 2349");
  for (const name of ["Bàn VIP tầng thượng số 12345", "Bàn 1"]) {
    const note = tableTransferNote(name, at);
    assert.ok(note.length <= 25, note);
    assert.match(note, /^[A-Z0-9 ]+$/);
    assert.doesNotMatch(note, /GD[A-F0-9]{16}/);
  }
});
