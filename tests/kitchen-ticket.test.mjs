import assert from "node:assert/strict";
import { test } from "node:test";
import { splitItemOptions } from "../src/lib/kitchen-ticket.ts";

test("options folded into the item name are split into lines", () => {
  assert.deepEqual(splitItemOptions("Trà sữa (Kích cỡ: Lớn, Topping: Trân châu)"), {
    name: "Trà sữa", options: ["Kích cỡ: Lớn", "Topping: Trân châu"],
  });
});

test("a dish without options keeps its whole name", () => {
  assert.deepEqual(splitItemOptions("Cơm gà xối mỡ"), { name: "Cơm gà xối mỡ", options: [] });
});

test("parentheses in the dish name itself are not taken as options", () => {
  assert.deepEqual(splitItemOptions("Cơm (đặc biệt)"), { name: "Cơm (đặc biệt)", options: [] });
  assert.deepEqual(splitItemOptions("Cơm (đặc biệt) (Thêm: Trứng)"), { name: "Cơm (đặc biệt)", options: ["Thêm: Trứng"] });
});

test("a choice containing a comma stays in one line", () => {
  assert.deepEqual(splitItemOptions("Bún (Topping: Chả, giò, Cay: Ít)"), { name: "Bún", options: ["Topping: Chả, giò", "Cay: Ít"] });
});
