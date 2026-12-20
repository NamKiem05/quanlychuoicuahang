"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { recordAdminActivity } from "@/lib/admin/activity-log";
import { findProvince } from "@/lib/vietnam-provinces";
import { bannerImageProblem, categoryImageProblem, imageInfo, platformImageMaxBytes } from "@/lib/image-info";
import {
  appRoutes, audiences, contentKeys, categoryIcons, dataSources, isSectionType, layoutsFor, sectionTypes, settingsProblem,
  sourcesFor, targetTypes, vietnamTime, weightFields, type HomeSection, type SectionType,
} from "@/lib/mobile-home";

const page = "/admin/content/mobile-home";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hex = /^#[0-9A-Fa-f]{6}$/;
const code = /^[a-z][a-z0-9_]{1,59}$/;
const slug = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

type Client = Awaited<ReturnType<typeof createClient>>;

async function admin() {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  return supabase;
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "").replace(/\s+/g, " ").trim();

function back(message: string, id?: string, anchor = ""): never {
  revalidatePath(page);
  if (id) revalidatePath(`${page}/${id}`);
  redirect(`${id ? `${page}/${id}` : page}?message=${message}${anchor}`);
}

/** Like back(), with a reason shown as is (only text written here, never user input). */
function backWith(detail: string, id?: string, anchor = ""): never {
  revalidatePath(page);
  if (id) revalidatePath(`${page}/${id}`);
  redirect(`${id ? `${page}/${id}` : page}?message=settings&detail=${encodeURIComponent(detail)}${anchor}`);
}

/**
 * Uploads a homepage image to platform-assets/homepage/ after reading what the file
 * really is (format, size in bytes and pixels). Returns the public URL, null when no file was
 * chosen, or a reason when the file is refused.
 */
async function uploadHomepageImage(supabase: Client, file: FormDataEntryValue | null, kind: "banner" | "category" = "banner"): Promise<string | null | { problem: string }> {
  if (!(file instanceof File) || file.size === 0) return null;
  const storageLimit = platformImageMaxBytes;
  const category = kind === "category";
  const validate = category ? categoryImageProblem : bannerImageProblem;
  if (file.size > storageLimit) return { problem: "Ảnh tối đa 3 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = imageInfo(bytes);
  const problem = validate(info, bytes.length);
  if (problem || !info) return { problem: problem ?? "Ảnh không hợp lệ." };
  let body: Uint8Array = bytes;
  let format = info;
  // Category tiles are small on the app: shrink category images over 2 MiB to a 512 px WebP.
  // Smaller originals stay untouched; the shared bucket accepts up to 3 MiB.
  if (category && bytes.length > 2 * 1024 * 1024) {
    try {
      const { default: sharp } = await import("sharp");
      body = await sharp(bytes, { limitInputPixels: 4096 * 4096 }).autoOrient()
        .resize(512, 512, { fit: "inside", withoutEnlargement: true }).webp({ lossless: true }).toBuffer();
      const optimized = imageInfo(body);
      if (!optimized || body.length > storageLimit) return { problem: "Không thể tối ưu ảnh. Hãy chọn ảnh nhỏ hơn." };
      format = optimized;
    } catch {
      return { problem: "Không xử lý được ảnh danh mục. Hãy chọn ảnh khác." };
    }
  }
  const path = `homepage/${randomUUID()}.${format.ext}`;
  const { error } = await supabase.storage.from("platform-assets").upload(path, body, { contentType: format.type, upsert: false, cacheControl: "31536000" });
  if (error) return { problem: "Không tải được ảnh lên. Kiểm tra quyền content.manage và bucket platform-assets." };
  return supabase.storage.from("platform-assets").getPublicUrl(path).data.publicUrl;
}

/** Renumbers the sections 10, 20, 30… in the given order. */
async function renumber(supabase: Client, ids: string[]) {
  for (const [index, id] of ids.entries()) {
    const { error } = await supabase.from("homepage_sections").update({ sort_order: (index + 1) * 10 }).eq("id", id);
    if (error) return false;
  }
  return true;
}

/** Adds a section of the chosen type as a draft at the end, then opens it. */
export async function createSection(form: FormData) {
  const supabase = await admin();
  const type = String(form.get("section_type") ?? "");
  const title = text(form, "title");
  if (!isSectionType(type) || title.length < 1 || title.length > 80) back("invalid");
  const kind = sectionTypes[type].kind;
  const { data: last } = await supabase.from("homepage_sections").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
  const base = `${type}_${Date.now().toString(36)}`.slice(0, 60);
  const settings: Record<string, unknown> = type === "banners" ? { fallback: "store_banners" }
    : type === "time_based" ? { timezone: "Asia/Ho_Chi_Minh", slots: [{ from: "06:00", to: "10:00", title: "Bữa sáng ngon miệng", keywords: ["phở", "bánh mì", "xôi"] }] }
    : type === "favorite_stores" || type === "recent_stores" ? { guest_local: true } : {};
  const result = await supabase.from("homepage_sections").insert({
    code: base, title, section_type: type, data_source: sourcesFor[type][0], layout_type: layoutsFor[kind][0],
    sort_order: (last?.sort_order ?? 0) + 10, status: "draft", is_active: true,
    requires_login: ["favorite_products", "reorder"].includes(type), settings,
  }).select("id").maybeSingle();
  if (result.error || !result.data) back("failed");
  await recordAdminActivity(supabase, "content.mobile_home_create", { type: "content", id: result.data.id, label: title }, { section_type: type });
  back("created", result.data.id);
}

/** Saves every field of a section. */
export async function saveSection(form: FormData) {
  const supabase = await admin();
  const id = String(form.get("id") ?? "");
  if (!uuid.test(id)) back("invalid");
  const { data: current } = await supabase.from("homepage_sections").select("section_type").eq("id", id).maybeSingle();
  if (!current || !isSectionType(current.section_type)) back("failed", id);
  const type = current.section_type as SectionType;
  const kind = sectionTypes[type].kind;

  const title = text(form, "title");
  const subtitle = text(form, "subtitle");
  const description = String(form.get("description") ?? "").trim();
  const sectionCode = String(form.get("code") ?? "").trim();
  const dataSource = String(form.get("data_source") ?? "");
  const layout = String(form.get("layout_type") ?? "");
  const audience = String(form.get("audience") ?? "all");
  const background = String(form.get("background_color") ?? "").trim();
  const textColor = String(form.get("text_color") ?? "").trim();
  const icon = String(form.get("icon") ?? "").trim();
  const itemLimit = Number(form.get("item_limit"));
  const minimumItems = Number(form.get("minimum_items"));
  const startAt = vietnamTime(form.get("start_at"));
  const endAt = vietnamTime(form.get("end_at"));
  const provinces = form.getAll("province_codes").map(Number).filter((value) => findProvince(value));
  const radiusKm = String(form.get("radius_km") ?? "").trim();
  const emptyText = text(form, "empty_text");
  const viewAll = String(form.get("view_all") ?? "");

  if (title.length < 1 || title.length > 80 || subtitle.length > 160 || description.length > 500 || !code.test(sectionCode)) back("invalid", id);
  if (!sourcesFor[type].includes(dataSource as never) || !Object.hasOwn(dataSources, dataSource)) back("invalid", id);
  if (!layoutsFor[kind].includes(layout as never)) back("invalid", id);
  if (!Object.hasOwn(audiences, audience)) back("invalid", id);
  if ((background && !hex.test(background)) || (textColor && !hex.test(textColor)) || (icon && !/^[a-z0-9-]{1,40}$/.test(icon))) back("invalid", id);
  if (!Number.isInteger(itemLimit) || itemLimit < 1 || itemLimit > 100 || !Number.isInteger(minimumItems) || minimumItems < 0 || minimumItems > itemLimit) back("limits", id);
  if (startAt === undefined || endAt === undefined) back("invalid", id);
  if (startAt && endAt && endAt <= startAt) back("dates", id);
  if (emptyText.length > 160) back("invalid", id);

  let special: Record<string, unknown> = {};
  const raw = String(form.get("special_settings") ?? "").trim();
  if (raw) {
    try { special = JSON.parse(raw); } catch { back("json", id); }
    if (!special || typeof special !== "object" || Array.isArray(special)) back("json", id);
  }
  const problem = settingsProblem(type, special);
  if (problem) redirect(`${page}/${id}?message=settings&detail=${encodeURIComponent(problem)}`);

  const settings: Record<string, unknown> = { ...special };
  for (const key of contentKeys) delete settings[key];
  if (type === "custom_content") {
    const body = String(form.get("body") ?? "").replace(/\r\n/g, "\n").trim();
    const label = text(form, "button_label");
    if (body.length > 600 || label.length > 30) back("content", id);
    const uploaded = await uploadHomepageImage(supabase, form.get("image_file"));
    if (uploaded && typeof uploaded === "object") backWith(uploaded.problem, id);
    const image = uploaded ?? String(form.get("image_url") ?? "").trim();
    if (image && (!/^https:\/\/\S+$/.test(image) || image.length > 1000)) back("content", id);
    if (!body && !image) back("content", id);
    const target = await readTarget(supabase, form);
    if (typeof target === "string") back(target, id);
    if (label && !target[0]) back("content", id);
    Object.assign(settings, { body: body || undefined, image_url: image || undefined, button_label: label || undefined,
      target_type: target[0] ?? undefined, target_value: target[1] ?? undefined });
    for (const key of contentKeys) if (settings[key] === undefined) delete settings[key];
  }
  if (form.get("dedupe") === "on") settings.dedupe = true;
  if (emptyText) settings.empty_text = emptyText;
  if (radiusKm) {
    const metres = Math.round(Number(radiusKm.replace(",", ".")) * 1000);
    if (!Number.isFinite(metres) || metres < 500 || metres > 50000) back("radius", id);
    settings.radius_m = metres;
  }
  if (viewAll === "section") settings.view_all = { type: "section" };
  else if (viewAll.startsWith("all_stores:")) {
    const sort = viewAll.slice("all_stores:".length);
    if (!["near", "rating", "sales"].includes(sort)) back("invalid", id);
    settings.view_all = { type: "all_stores", value: sort };
  } else if (viewAll.startsWith("route:")) {
    const route = viewAll.slice("route:".length);
    if (!Object.hasOwn(appRoutes, route)) back("invalid", id);
    settings.view_all = { type: "route", value: route };
  } else if (viewAll) back("invalid", id);

  const { data, error } = await supabase.from("homepage_sections").update({
    code: sectionCode, title, subtitle, description, data_source: dataSource, layout_type: layout, audience,
    icon: icon || null, background_color: background || null, text_color: textColor || null,
    item_limit: itemLimit, minimum_items: minimumItems, start_at: startAt, end_at: endAt,
    province_codes: provinces.length ? provinces : null, settings,
    hide_if_empty: form.get("hide_if_empty") === "on", requires_login: form.get("requires_login") === "on",
    show_view_all: form.get("show_view_all") === "on" && Boolean(settings.view_all),
    status: form.get("status") === "published" ? "published" : "draft",
    is_active: form.get("is_active") === "on",
  }).eq("id", id).select("id").maybeSingle();
  if (error?.code === "23505") back("code", id);
  if (error || !data) back("failed", id);
  await recordAdminActivity(supabase, "content.mobile_home_update", { type: "content", id, label: title }, { code: sectionCode, status: form.get("status") === "published" ? "published" : "draft" });
  back("saved", id);
}

/** Turns a section on or off, or publishes it / takes it back to draft, from the list. */
export async function setSectionState(form: FormData) {
  const supabase = await admin();
  const id = String(form.get("id") ?? "");
  const change = String(form.get("change") ?? "");
  const fields = { on: { is_active: true }, off: { is_active: false }, publish: { status: "published" }, draft: { status: "draft" } }[change];
  if (!uuid.test(id) || !fields) back("invalid");
  const { data, error } = await supabase.from("homepage_sections").update(fields).eq("id", id).select("id, title").maybeSingle();
  if (error || !data) back("failed");
  await recordAdminActivity(supabase, `content.mobile_home_${change === "on" || change === "off" ? "toggle" : change}`, { type: "content", id, label: data.title }, fields);
  back("state", undefined, `#section-${id}`);
}

/** Moves a section one place up or down (the list is renumbered 10, 20, 30…). */
export async function moveSection(form: FormData) {
  const supabase = await admin();
  const id = String(form.get("id") ?? "");
  const direction = String(form.get("direction") ?? "");
  if (!uuid.test(id) || !["up", "down"].includes(direction)) back("invalid");
  const { data: rows, error } = await supabase.from("homepage_sections").select("id").order("sort_order").order("code");
  if (error || !rows) back("failed");
  const ids = rows.map((row) => row.id as string);
  const at = ids.indexOf(id);
  const to = direction === "up" ? at - 1 : at + 1;
  if (at < 0 || to < 0 || to >= ids.length) back("invalid");
  [ids[at], ids[to]] = [ids[to], ids[at]];
  if (!(await renumber(supabase, ids))) back("failed");
  await recordAdminActivity(supabase, "content.mobile_home_move", { type: "content", id }, { direction });
  back("moved", undefined, `#section-${id}`);
}

/** Copies a section and its items as a draft right after it. */
export async function duplicateSection(form: FormData) {
  const supabase = await admin();
  const id = String(form.get("id") ?? "");
  if (!uuid.test(id)) back("invalid");
  const { data: source } = await supabase.from("homepage_sections").select("*").eq("id", id).maybeSingle();
  if (!source) back("failed");
  const original = source as HomeSection & Record<string, unknown>;
  const copy = { ...original } as Record<string, unknown>;
  for (const key of ["id", "created_at", "updated_at", "updated_by"]) delete copy[key];
  copy.code = `${original.code.slice(0, 50)}_${Date.now().toString(36).slice(-6)}`.slice(0, 60);
  copy.title = `${original.title} (bản sao)`.slice(0, 80);
  copy.status = "draft";
  copy.sort_order = original.sort_order + 1;
  const inserted = await supabase.from("homepage_sections").insert(copy).select("id").maybeSingle();
  if (inserted.error || !inserted.data) back("failed");
  const { data: items } = await supabase.from("homepage_section_items").select("*").eq("section_id", id);
  if (items?.length) {
    const rows = items.map((item) => {
      const row = { ...item, section_id: inserted.data!.id } as Record<string, unknown>;
      for (const key of ["id", "created_at", "updated_at"]) delete row[key];
      return row;
    });
    const { error } = await supabase.from("homepage_section_items").insert(rows);
    if (error) back("failed", inserted.data.id);
  }
  const { data: all } = await supabase.from("homepage_sections").select("id").order("sort_order").order("code");
  if (all) await renumber(supabase, all.map((row) => row.id as string));
  await recordAdminActivity(supabase, "content.mobile_home_duplicate", { type: "content", id: inserted.data.id, label: String(copy.title) }, { from: original.code });
  back("duplicated", inserted.data.id);
}

export async function deleteSection(form: FormData) {
  const supabase = await admin();
  const id = String(form.get("id") ?? "");
  if (!uuid.test(id) || form.get("confirm_delete") !== "yes") back("invalid", uuid.test(id) ? id : undefined);
  const { data, error } = await supabase.from("homepage_sections").delete().eq("id", id).select("id, title, code").maybeSingle();
  if (error || !data) back("failed", id);
  await recordAdminActivity(supabase, "content.mobile_home_delete", { type: "content", id, label: data.title }, { code: data.code });
  back("deleted");
}

/** The target of a banner or category: [type, value] or a message key when invalid. */
async function readTarget(supabase: Client, form: FormData): Promise<[string | null, string | null] | string> {
  const type = String(form.get("target_type") ?? "");
  const value = String(form.get("target_value") ?? "").trim();
  if (!type) return [null, null];
  if (!Object.hasOwn(targetTypes, type)) return "invalid";
  if (type === "promotion") return [type, null];
  if (type === "store" && !slug.test(value)) return "target";
  if (type === "product") {
    const [store, product] = value.split("/");
    if (!store || !slug.test(store) || !product || !uuid.test(product)) return "target";
  }
  if (type === "url" && (!/^https:\/\/\S+$/.test(value) || value.length > 500)) return "target";
  if ((type === "search" || type === "category") && value.length > 80) return "target";
  if (type === "business_category") {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value) || value.length > 100) return "target";
    const { data } = await supabase.from("business_categories").select("id").eq("slug", value).maybeSingle();
    if (!data) return "business-category";
  }
  return [type, value || null];
}

/** Adds a hand-picked product or store, or adds/edits a banner or category, of a section. */
export async function saveItem(form: FormData) {
  const supabase = await admin();
  const sectionId = String(form.get("section_id") ?? "");
  const itemId = String(form.get("item_id") ?? "");
  if (!uuid.test(sectionId) || (itemId && !uuid.test(itemId))) back("invalid");
  const { data: section } = await supabase.from("homepage_sections").select("section_type").eq("id", sectionId).maybeSingle();
  if (!section || !isSectionType(section.section_type)) back("failed", sectionId);
  const kind = sectionTypes[section.section_type as SectionType].items;
  if (!kind) back("invalid", sectionId);

  const startAt = vietnamTime(form.get("start_at"));
  const endAt = vietnamTime(form.get("end_at"));
  if (startAt === undefined || endAt === undefined || (startAt && endAt && endAt <= startAt)) back("dates", sectionId);
  const { data: last } = await supabase.from("homepage_section_items").select("sort_order").eq("section_id", sectionId).order("sort_order", { ascending: false }).limit(1).maybeSingle();
  const fields: Record<string, unknown> = { item_type: kind, start_at: startAt, end_at: endAt, is_active: form.get("is_active") !== "off" };
  if (!itemId) Object.assign(fields, { section_id: sectionId, sort_order: (last?.sort_order ?? 0) + 10 });

  if ((kind === "product" || kind === "store") && itemId) {
    // Editing a picked product or store: only its schedule.
  } else if (kind === "product") {
    const productId = String(form.get("product_id") ?? "");
    if (!uuid.test(productId)) back("invalid", sectionId);
    const { data: product } = await supabase.from("products").select("id, store_id").eq("id", productId).maybeSingle();
    if (!product) back("missing", sectionId);
    Object.assign(fields, { product_id: product.id, store_id: product.store_id });
  } else if (kind === "store") {
    const storeSlug = String(form.get("store_slug") ?? "").trim().toLowerCase();
    const { data: store } = slug.test(storeSlug) ? await supabase.from("stores").select("id").eq("slug", storeSlug).maybeSingle() : { data: null };
    if (!store) back("missing", sectionId);
    fields.store_id = store.id;
  } else {
    const title = text(form, "title");
    const target = await readTarget(supabase, form);
    if (typeof target === "string") back(target, sectionId);
    if (title.length < 1 || title.length > 80) back("invalid", sectionId);
    Object.assign(fields, { title, target_type: target[0], target_value: target[1] });
    if (kind === "banner" || kind === "promotion") {
      const uploaded = await uploadHomepageImage(supabase, form.get("image_file"));
      if (uploaded && typeof uploaded === "object") backWith(uploaded.problem, sectionId, "#items");
      const image = uploaded ?? String(form.get("image_url") ?? "").trim();
      const subtitle = text(form, "subtitle");
      const tag = text(form, "tag");
      const imageOk = image ? /^https:\/\/\S+$/.test(image) && image.length <= 1000 : kind === "promotion";
      if (!imageOk || subtitle.length > 160 || tag.length > 30) back(kind === "banner" ? "banner" : "promotion", sectionId);
      Object.assign(fields, { image_url: image || null, subtitle: subtitle || null, tag: tag || null });
    } else {
      const icon = String(form.get("icon") ?? "");
      const tint = String(form.get("tint") ?? "").trim();
      const soft = String(form.get("soft") ?? "").trim();
      if (!Object.hasOwn(categoryIcons, icon) || (tint && !hex.test(tint)) || (soft && !hex.test(soft))) back("invalid", sectionId);
      const uploaded = await uploadHomepageImage(supabase, form.get("image_file"), "category");
      if (uploaded && typeof uploaded === "object") backWith(uploaded.problem, sectionId, "#items");
      if (uploaded) fields.image_url = uploaded;
      else if (form.get("remove_image") === "on") fields.image_url = null;
      Object.assign(fields, { icon, tint: tint || null, soft: soft || null });
    }
  }

  const result = itemId
    ? await supabase.from("homepage_section_items").update(fields).eq("id", itemId).eq("section_id", sectionId).select("id").maybeSingle()
    : await supabase.from("homepage_section_items").insert(fields).select("id").maybeSingle();
  if (result.error?.code === "23505") back("duplicate", sectionId);
  if (result.error || !result.data) back("failed", sectionId);
  await recordAdminActivity(supabase, itemId ? "content.mobile_home_item_update" : "content.mobile_home_item_add", { type: "content", id: result.data.id, label: String(fields.title ?? kind) }, { section_id: sectionId });
  back(itemId ? "item-saved" : "item-added", sectionId, "#items");
}

/** Moves, hides/shows or removes a hand-picked item. */
export async function changeItem(form: FormData) {
  const supabase = await admin();
  const sectionId = String(form.get("section_id") ?? "");
  const itemId = String(form.get("item_id") ?? "");
  const change = String(form.get("change") ?? "");
  if (!uuid.test(sectionId) || !uuid.test(itemId) || !["up", "down", "on", "off", "delete", "copy-banner", "move-banner"].includes(change)) back("invalid");
  if (change === "copy-banner") {
    const { data: source } = await supabase.from("homepage_section_items")
      .select("title, subtitle, tag, image_url, target_type, target_value, start_at, end_at, province_codes, store_id")
      .eq("section_id", sectionId).eq("id", itemId).eq("item_type", "banner").maybeSingle();
    if (!source) back("failed", sectionId, "#items");
    const { data: last, error } = await supabase.from("homepage_section_items").select("sort_order")
      .eq("section_id", sectionId).order("sort_order", { ascending: false }).limit(1).maybeSingle();
    if (error) back("failed", sectionId, "#items");
    const copy = await supabase.from("homepage_section_items").insert({
      ...source, item_type: "banner", section_id: sectionId, is_active: false, sort_order: (last?.sort_order ?? 0) + 10,
      title: Array.from(String(source.title)).slice(0, 70).join("") + " (bản sao)",
    }).select("id").single();
    if (copy.error || !copy.data) back("failed", sectionId, "#items");
    await recordAdminActivity(supabase, "content.mobile_home_item_add", { type: "content", id: copy.data.id }, { section_id: sectionId, source: itemId });
    back("banner-copied", sectionId, "#items");
  }
  if (change === "delete") {
    const { error } = await supabase.from("homepage_section_items").delete().eq("id", itemId).eq("section_id", sectionId);
    if (error) back("failed", sectionId);
  } else if (change === "on" || change === "off") {
    const { error } = await supabase.from("homepage_section_items").update({ is_active: change === "on" }).eq("id", itemId).eq("section_id", sectionId);
    if (error) back("failed", sectionId);
  } else {
    const { data: rows, error: readError } = await supabase.from("homepage_section_items").select("id, item_type, sort_order").eq("section_id", sectionId).order("sort_order").order("created_at");
    if (readError || !rows) back("failed", sectionId, "#items");
    const ids = (rows ?? []).map((row) => row.id as string);
    const at = ids.indexOf(itemId);
    const drag = change === "move-banner";
    if (drag && (rows.some(row => row.item_type !== "banner") || form.get("order") !== JSON.stringify(ids))) back("stale", sectionId, "#items");
    const to = drag ? ids.indexOf(String(form.get("target_id"))) : change === "up" ? at - 1 : at + 1;
    if (at < 0 || to < 0 || to >= ids.length) back("invalid", sectionId);
    ids.splice(at, 1);
    ids.splice(to, 0, itemId);
    const ranks = new Map(rows.map(row => [row.id, Number(row.sort_order)]));
    const left = ranks.get(ids[to - 1]);
    const right = ranks.get(ids[to + 1]);
    const rank = left === undefined ? (right ?? 20) - 10 : right === undefined ? left + 10 : Math.floor((left + right) / 2);
    // Only renumber when there is no integer between the two neighbours.
    const single = rows[at].item_type === "banner" && (left === undefined || rank > left) && (right === undefined || rank < right);
    for (const [index, id] of ids.entries()) {
      const sort_order = single ? rank : (index + 1) * 10;
      if ((single && id !== itemId) || ranks.get(id) === sort_order) continue;
      const { error } = await supabase.from("homepage_section_items").update({ sort_order }).eq("section_id", sectionId).eq("id", id);
      if (error) back("failed", sectionId);
    }
  }
  await recordAdminActivity(supabase, `content.mobile_home_item_${change === "on" || change === "off" ? "toggle" : change === "delete" ? "delete" : "move"}`, { type: "content", id: itemId }, { section_id: sectionId, change });
  back("item-changed", sectionId, "#items");
}

/** Saves the platform ranking weights (in %, adding up to 100) and limits. */
export async function saveRanking(form: FormData) {
  const supabase = await admin();
  const weights = weightFields.map(([field]) => [field, Number(String(form.get(field) ?? "").replace(",", "."))] as const);
  if (weights.some(([, value]) => !Number.isFinite(value) || value < 0 || value > 100)) back("weights");
  // Rounded to 0.1 %, stored as fractions with three decimals.
  const fractions = weights.map(([field, value]) => [field, Math.round(value * 10) / 1000] as const);
  const total = fractions.reduce((sum, [, value]) => sum + value, 0);
  if (Math.abs(total - 1) > 0.0005) back("weights");
  const limits = {
    per_store_cap: Number(form.get("per_store_cap")), default_radius_m: Math.round(Number(String(form.get("default_radius_km") ?? "").replace(",", ".")) * 1000),
    new_store_days: Number(form.get("new_store_days")), recent_store_limit: Number(form.get("recent_store_limit")),
  };
  if (!Number.isInteger(limits.per_store_cap) || limits.per_store_cap < 1 || limits.per_store_cap > 10
    || !Number.isInteger(limits.default_radius_m) || limits.default_radius_m < 500 || limits.default_radius_m > 50000
    || !Number.isInteger(limits.new_store_days) || limits.new_store_days < 1 || limits.new_store_days > 365
    || !Number.isInteger(limits.recent_store_limit) || limits.recent_store_limit < 1 || limits.recent_store_limit > 50) back("ranking-limits");
  const { data, error } = await supabase.from("recommendation_settings").update({ ...Object.fromEntries(fractions), ...limits }).eq("id", true).select("id").maybeSingle();
  if (error || !data) back("failed");
  await recordAdminActivity(supabase, "content.mobile_home_ranking", { type: "content", label: "Trọng số xếp hạng" }, { ...Object.fromEntries(fractions), ...limits });
  back("ranking", undefined, "#ranking");
}

/** Saves a new order of all sections (drag and drop on the list). */
export async function reorderSections(form: FormData) {
  const supabase = await admin();
  let order: unknown;
  try { order = JSON.parse(String(form.get("order") ?? "")); } catch { back("invalid"); }
  if (!Array.isArray(order) || !order.every((id) => typeof id === "string" && uuid.test(id))) back("invalid");
  const ids = order as string[];
  const { data: rows, error } = await supabase.from("homepage_sections").select("id");
  if (error || !rows) back("failed");
  const current = new Set(rows.map((row) => row.id as string));
  // The list must be exactly the sections there are now (someone else may have added or deleted one).
  if (ids.length !== current.size || new Set(ids).size !== ids.length || ids.some((id) => !current.has(id))) back("stale");
  if (!(await renumber(supabase, ids))) back("failed");
  await recordAdminActivity(supabase, "content.mobile_home_reorder", { type: "content", label: "Thứ tự các mục" }, { count: ids.length });
  back("moved");
}

/** Publishes the whole draft (after the admin confirms): the app shows it within about a minute. */
export async function publishHomepage(form: FormData) {
  const supabase = await admin();
  if (form.get("confirm_publish") !== "yes") back("confirm");
  const note = text(form, "note").slice(0, 200);
  const expected = String(form.get("expected_change") ?? "");
  const { data, error } = await supabase.rpc("admin_publish_homepage", { p_note: note, p_expected_change: expected || null });
  if (error?.code === "40001") back("changed");
  if (error || !data) back("failed");
  const result = data as { id: string; version_no: number; sections: number; items: number };
  await recordAdminActivity(supabase, "content.mobile_home_release", { type: "content", id: result.id, label: `Phiên bản ${result.version_no}` },
    { version_no: result.version_no, sections: result.sections, items: result.items, note });
  revalidatePath(`${page}/versions`);
  back("published");
}

/** Copies a version back into the draft (not published: review, then publish). */
export async function restoreVersion(form: FormData) {
  const supabase = await admin();
  const id = String(form.get("version_id") ?? "");
  if (!uuid.test(id) || form.get("confirm_restore") !== "yes") back("confirm");
  const { data, error } = await supabase.rpc("admin_restore_homepage_version", { p_version_id: id });
  if (error || !data) back("failed");
  const result = data as { version_no: number; sections: number; dropped_items: number };
  await recordAdminActivity(supabase, "content.mobile_home_restore", { type: "content", id, label: `Phiên bản ${result.version_no}` }, result);
  revalidatePath(`${page}/versions`);
  back(result.dropped_items > 0 ? "restored-partial" : "restored");
}
