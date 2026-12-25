import assert from "node:assert/strict";
import { test } from "node:test";
import { donutCircumference, donutLayout } from "../src/lib/donut-chart.ts";

test("arcs follow the values, skip empty parts and leave gaps only between parts", () => {
  const { total, segments } = donutLayout([{ key: "a", value: 3 }, { key: "b", value: 0 }, { key: "c", value: 1 }]);
  assert.equal(total, 4);
  assert.deepEqual(segments.map((s) => s.key), ["a", "c"]);
  assert.ok(Math.abs(segments[0].dash - (donutCircumference * 0.75 - 2.4)) < 1e-9);
  assert.ok(Math.abs(segments[1].offset - donutCircumference * 0.75) < 1e-9);
  const single = donutLayout([{ key: "only", value: 5 }]).segments[0];
  assert.ok(Math.abs(single.dash - donutCircumference) < 1e-9);
});

test("labels on the same side are at least 34 units apart", () => {
  const { labels } = donutLayout([1, 1, 1, 1, 30].map((value, index) => ({ key: String(index), value })));
  for (const right of [true, false]) {
    const ys = labels.filter((l) => l.right === right).map((l) => l.end.y).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 34 - 1e-9);
  }
});
