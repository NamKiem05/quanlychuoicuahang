import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import ts from "typescript";
import * as home from "../src/lib/mobile-home.ts";
import sharp from "sharp";
import * as images from "../src/lib/image-info.ts";

// Exercise the actual Server Actions without writing to the project's storage or database.
const code = ts.transpileModule(
  readFileSync(new URL("../src/app/admin/content/mobile-home/actions.ts", import.meta.url), "utf8"),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  },
).outputText;

function setup(sectionType = "banners") {
  const section = randomUUID();
  const rows = [];
  const uploads = [];
  const bodies = [];
  const permissions = [];
  function from(table) {
    const filters = [];
    let patch, remove, inserted, descending;
    const query = {
      select() {
        return query;
      },
      eq(key, value) {
        filters.push((row) => row[key] === value);
        return query;
      },
      order(key, options) {
        if (key === "sort_order") descending = options?.ascending === false;
        return query;
      },
      limit() {
        return query;
      },
      update(data) {
        patch = data;
        return query;
      },
      insert(data) {
        inserted = { ...data, id: randomUUID() };
        rows.push(inserted);
        return query;
      },
      delete() {
        remove = true;
        return query;
      },
      then(done) {
        const data = table === "homepage_sections" ? [{ id: section, section_type: sectionType }] : rows;
        const result = data
          .filter((row) => filters.every((check) => check(row)))
          .sort((a, b) => (descending ? -1 : 1) * (a.sort_order - b.sort_order));
        if (patch) result.forEach((row) => Object.assign(row, patch));
        if (remove) result.forEach((row) => rows.splice(rows.indexOf(row), 1));
        done({ data: result, error: null });
      },
      async maybeSingle() {
        return { data: inserted ?? (await query).data[0] ?? null };
      },
      async single() {
        return query.maybeSingle();
      },
    };
    return query;
  }
  const storage = {
    from: () => ({
      upload: async (path, bytes) => {
        bodies.push(bytes);
        uploads.push(path);
        return { error: null };
      },
      getPublicUrl: (path) => ({ data: { publicUrl: "https://example.org/" + path } }),
    }),
  };
  const deps = {
    "node:crypto": { randomUUID },
    "next/navigation": {
      redirect: (url) => {
        throw Error(url);
      },
    },
    "next/cache": { revalidatePath() {} },
    "@/lib/supabase/server": { createClient: async () => ({ from, storage }) },
    "@/lib/platform-account": { requirePlatformPermission: async (_, permission) => permissions.push(permission) },
    "@/lib/admin/activity-log": { recordAdminActivity: async () => {} },
    "@/lib/image-info": images,
    sharp: { default: sharp },
    "@/lib/mobile-home": home,
  };
  const api = {};
  new Function("exports", "require", code)(api, (id) => deps[id] ?? {});
  async function submit(fields, message) {
    const data = new FormData();
    data.set("section_id", section);
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    await assert.rejects(
      (fields.change ? api.changeItem : api.saveItem)(data),
      new RegExp("message=" + message + "(?:#|&|$)"),
    );
    assert.equal(permissions.pop(), "content.manage");
  }
  return { submit, rows, uploads, bodies };
}

test("Banner actions preserve schedule and navigation, isolate copies, reject stale moves and scope mutations", async () => {
  const { submit, rows } = setup();
  const fields = {
    title: "Banner",
    image_url: "https://example.org/banner.jpg",
    target_type: "search",
    target_value: "phở",
    tag: "Xem món",
    start_at: "2030-01-01T10:00",
    end_at: "2030-01-02T10:00",
  };
  await submit(fields, "item-added");
  const first = rows[0];
  assert.equal(home.inputTime(first.start_at), fields.start_at);
  await submit({ ...fields, item_id: first.id, title: "Đã sửa", end_at: fields.start_at }, "dates");
  assert.equal(first.title, fields.title);
  await submit({ ...fields, item_id: first.id, title: "Đã sửa" }, "item-saved");
  assert.equal(first.title, "Đã sửa");
  await submit({ change: "copy-banner", item_id: first.id }, "banner-copied");
  const copy = rows[1];
  assert.equal(copy.is_active, false);
  for (const key of ["image_url", "tag", "target_type", "target_value", "start_at", "end_at"])
    assert.equal(copy[key], first[key]);
  await submit({ change: "on", item_id: copy.id }, "item-changed");
  assert.equal(copy.is_active, true);
  const move = { change: "move-banner", item_id: copy.id, target_id: first.id };
  await submit({ ...move, order: "[]" }, "stale");
  await submit({ ...move, order: JSON.stringify([first.id, copy.id]) }, "item-changed");
  assert.ok(copy.sort_order < first.sort_order);
  await submit({ change: "down", item_id: copy.id }, "item-changed");
  assert.ok(first.sort_order < copy.sort_order);
  await submit({ change: "off", item_id: copy.id }, "item-changed");
  assert.equal(copy.is_active, false);
  await submit({ change: "delete", item_id: copy.id, section_id: randomUUID() }, "item-changed");
  assert.equal(rows.length, 2);
  await submit({ change: "delete", item_id: copy.id }, "item-changed");
  assert.deepEqual(rows, [first]);
});

test("Banner upload validates bytes, dimensions and size before storage", async () => {
  const { submit, rows, uploads } = setup();
  const png = Buffer.alloc(32);
  png.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  png.writeUInt32BE(400, 20);
  const add = (bytes, message) =>
    submit({ title: "Banner", image_file: new File([bytes], "banner.png", { type: "image/png" }) }, message);
  await add(Buffer.from("not an image"), "settings");
  await add(Buffer.alloc(2 * 1024 * 1024 + 1), "settings");
  png.writeUInt32BE(400, 16);
  await add(png, "settings");
  assert.equal(uploads.length, 0);
  png.writeUInt32BE(800, 16);
  await add(png, "item-added");
  assert.equal(uploads.length, 1);
  assert.equal(rows[0].image_url, "https://example.org/" + uploads[0]);
});

test("Category upload preserves small originals and fits a 3 MiB transparent image into shared storage", async () => {
  const { submit, uploads, bodies } = setup("categories");
  const png = await sharp({ create: { width: 900, height: 900, channels: 4, background: "#ffffff00" } }).png().toBuffer();
  const add = (bytes, message) => submit({
    title: "Danh mục", icon: "food", image_file: new File([bytes], "category.png", {type: "image/png"}),
  }, message);
  await add(png, "item-added");
  assert.deepEqual(Buffer.from(bodies[0]), png);
  const full = Buffer.alloc(3 * 1024 * 1024);
  png.copy(full);
  await add(full, "item-added");
  assert.match(uploads[1], /\.webp$/);
  assert.ok(bodies[1].length <= 2 * 1024 * 1024);
  const info = await sharp(bodies[1]).metadata();
  assert.equal(info.hasAlpha, true);
  assert.equal(info.width, 512);
  await add(Buffer.alloc(full.length + 1), "settings");
  assert.equal(uploads.length, 2);
});
