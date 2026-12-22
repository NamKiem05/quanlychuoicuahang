"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { recordAdminActivity } from "@/lib/admin/activity-log";
import { bannerImageProblem, categoryImageProblem, imageInfo, platformImageMaxBytes, type ImageInfo } from "@/lib/image-info";
import {
  SEASONAL_CODE, fromVietnamInput, isSeasonalImagePath, seasonalColorKeys, seasonalConfigProblem, seasonalEffectKeys,
  sectionCodeOf, sectionSlotOf, seasonalImageMaxSide, seasonalSectionSlots, seasonalImageKeys, seasonalKinds, seasonalPresets, seasonalAudiences, type SeasonalConfig, type SeasonalIntensity, type SeasonalKind,
} from "@/lib/seasonal-themes";

const page = "/admin/content/seasonal-themes";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX = /^#[0-9a-f]{6}$/i;

type Client = Awaited<ReturnType<typeof createClient>>;

async function admin() {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  return supabase;
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "").replace(/\s+/g, " ").trim();

function back(message: string, id?: string): never {
  revalidatePath(page);
  if (id) revalidatePath(`${page}/${id}`);
  redirect(`${id ? `${page}/${id}` : page}?message=${message}`);
}

/** Database refusals told apart by their code (raised in migration 202612210004). */
function problemOf(error: { code?: string; message?: string } | null): string {
  if (!error) return "failed";
  if (error.code === "23505") return "code";
  if (error.message?.includes("schedule required") || error.code === "23514") return "schedule";
  if (error.message?.includes("publish first")) return "publish-first";
  if (error.code === "42501") return "forbidden";
  return "failed";
}

/**
 * Shrinks a picture to the size the app shows it at and stores it as WebP (transparency kept).
 * The original stays when it is already that small and lighter than the WebP. Null if the picture
 * cannot be read.
 */
async function optimized(bytes: Uint8Array, info: ImageInfo, maxSide: number): Promise<{ body: Uint8Array; info: ImageInfo } | null> {
  try {
    const { default: sharp } = await import("sharp");
    const output = await sharp(bytes, { limitInputPixels: 4096 * 4096 }).autoOrient()
      .resize(maxSide, maxSide, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, alphaQuality: 90, effort: 4 }).toBuffer();
    const body = new Uint8Array(output);
    const result = imageInfo(body);
    if (!result) return null;
    const fits = Math.max(info.width, info.height) <= maxSide;
    return fits && bytes.length <= body.length ? { body: bytes, info } : { body, info: result };
  } catch (error) {
    console.error("[seasonal-themes] image optimise failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Uploads one theme picture after reading what the file really is, shrunk for its place on the app
 * (seasonalImageMaxSide). Returns its storage path.
 */
async function uploadImage(supabase: Client, file: FormDataEntryValue | null, key: string): Promise<string | null | { problem: string }> {
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > platformImageMaxBytes) return { problem: "image-size" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = imageInfo(bytes);
  if (!info) return { problem: "image" };
  const banner = key === "banner";
  if ((banner ? bannerImageProblem : categoryImageProblem)(info, bytes.length)) return { problem: banner ? "image-banner" : "image" };
  const ready = await optimized(bytes, info, seasonalImageMaxSide(key));
  if (!ready) return { problem: "image" };
  const path = `seasonal/${randomUUID()}.${ready.info.ext}`;
  const { error } = await supabase.storage.from("platform-assets").upload(path, ready.body, { contentType: ready.info.type, upsert: false, cacheControl: "31536000" });
  if (error) {
    // The storage reason (policy, size, type) for the server log; the admin sees the plain notice.
    console.error("[seasonal-themes] upload refused:", error.message);
    return { problem: "upload" };
  }
  return path;
}

/**
 * Uploads one picture ahead of a save. The editor sends each new picture this way, one per
 * request, so a save never carries several files at once (server actions take 4.5 MB a request).
 */
export async function uploadSeasonalImage(form: FormData): Promise<{ path: string } | { problem: string }> {
  const supabase = await admin();
  const key = text(form, "key");
  if (!(seasonalImageKeys as readonly string[]).includes(key) && !sectionCodeOf(key)) return { problem: "invalid" };
  const uploaded = await uploadImage(supabase, form.get("file"), key);
  if (!uploaded) return { problem: "image" };
  return typeof uploaded === "string" ? { path: uploaded } : uploaded;
}

/** Builds the draft config from the editor form; pictures are uploaded on the way. */
async function configFromForm(supabase: Client, form: FormData): Promise<SeasonalConfig | { problem: string }> {
  const config: SeasonalConfig = {};
  const colors: SeasonalConfig["colors"] = {};
  for (const key of seasonalColorKeys) {
    const value = text(form, `color_${key}`).toUpperCase();
    if (!value) continue;
    if (!HEX.test(value)) return { problem: "color" };
    colors[key] = value;
  }
  if (Object.keys(colors).length) config.colors = colors;

  const images: SeasonalConfig["images"] = {};
  for (const key of seasonalImageKeys) {
    const uploaded = await uploadImage(supabase, form.get(`image_${key}`), key);
    if (uploaded && typeof uploaded === "object") return uploaded;
    if (uploaded) { images[key] = uploaded; continue; }
    if (form.get(`remove_${key}`) === "on") continue;
    const current = text(form, `current_${key}`);
    if (current && isSeasonalImagePath(current)) images[key] = current;
  }
  if (Object.keys(images).length) config.images = images;

  // A home section's own pictures: fields image_/current_/remove_<slot>-<code>, slot box, cornerl or cornerr.
  const keys = new Set([...form.keys()].flatMap((name) => {
    const key = /^(?:image|current)_(.+)$/.exec(name)?.[1];
    return key && sectionSlotOf(key) ? [key] : [];
  }));
  for (const key of keys) {
    const { slot, code } = sectionSlotOf(key)!;
    const map = (config[seasonalSectionSlots[slot]] ??= {});
    const uploaded = await uploadImage(supabase, form.get(`image_${key}`), key);
    if (uploaded && typeof uploaded === "object") return uploaded;
    if (uploaded) { map[code] = uploaded; continue; }
    if (form.get(`remove_${key}`) === "on") continue;
    const current = text(form, `current_${key}`);
    if (current && isSeasonalImagePath(current)) map[code] = current;
  }
  for (const map of Object.values(seasonalSectionSlots)) if (config[map] && !Object.keys(config[map]!).length) delete config[map];

  // Colours per home section: fields section_color_<code> (title), section_text_<code>, section_price_<code>.
  const sectionColorFields = { color: "section_title_colors", text: "section_text_colors", price: "section_price_colors" } as const;
  for (const [name, raw] of form.entries()) {
    const match = /^section_(color|text|price)_(.+)$/.exec(name);
    if (!match || !sectionCodeOf(`box-${match[2]}`) || typeof raw !== "string" || !raw.trim()) continue;
    const value = raw.trim().toUpperCase();
    if (!HEX.test(value)) return { problem: "color" };
    (config[sectionColorFields[match[1] as keyof typeof sectionColorFields]] ??= {})[match[2]] = value;
  }

  const effects: SeasonalConfig["effects"] = {};
  for (const key of seasonalEffectKeys) {
    const intensity = Number(form.get(`intensity_${key}`) ?? 2);
    const enabled = form.get(`effect_${key}`) === "on";
    if (!enabled && !form.has(`intensity_${key}`)) continue;
    effects[key] = { enabled, intensity: ([1, 2, 3].includes(intensity) ? intensity : 2) as SeasonalIntensity };
  }
  if (Object.values(effects).some((effect) => effect?.enabled)) config.effects = effects;

  const greeting = text(form, "greeting");
  if (greeting) config.greeting = greeting;

  const problem = seasonalConfigProblem(config);
  return problem ? { problem: "config" } : config;
}

/** "Tạo chủ đề": a draft from the preset of its kind, then the editor. */
export async function createSeasonalTheme(form: FormData) {
  const supabase = await admin();
  const name = text(form, "name").slice(0, 80);
  const code = text(form, "code").toLowerCase();
  const kind = text(form, "kind") as SeasonalKind;
  if (!name || !SEASONAL_CODE.test(code) || code.length > 40 || !(kind in seasonalKinds)) back("invalid");
  const { data, error } = await supabase.rpc("admin_save_seasonal_theme", {
    target: null,
    payload: { code, name, kind, draft: seasonalPresets[kind], activation: "auto", audience: "app", priority: 0 },
  });
  if (error || typeof data !== "string") back(problemOf(error));
  await recordAdminActivity(supabase, "content.seasonal_theme_create", { type: "theme", id: data, label: name }, { kind, code });
  back("created", data);
}

/** The editor form: saves the draft and settings; with intent=publish, publishes it too. */
export async function saveSeasonalTheme(form: FormData) {
  const supabase = await admin();
  const id = text(form, "id");
  if (!UUID.test(id)) back("invalid");
  const name = text(form, "name").slice(0, 80);
  const code = text(form, "code").toLowerCase();
  const kind = text(form, "kind");
  const activation = text(form, "activation") === "manual" ? "manual" : "auto";
  const audience = text(form, "audience");
  const priority = Math.round(Number(form.get("priority") ?? 0));
  const startsAt = fromVietnamInput(form.get("starts_at"));
  const endsAt = fromVietnamInput(form.get("ends_at"));
  if (!name || !SEASONAL_CODE.test(code) || code.length > 40 || !(kind in seasonalKinds) || !(audience in seasonalAudiences)
    || !Number.isFinite(priority) || priority < 0 || priority > 100) back("invalid", id);
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) back("dates", id);

  const draft = await configFromForm(supabase, form);
  if ("problem" in draft) back(String(draft.problem), id);

  const { error } = await supabase.rpc("admin_save_seasonal_theme", {
    target: id,
    payload: { code, name, kind, draft, activation, audience, priority, starts_at: startsAt, ends_at: endsAt },
  });
  if (error) back(problemOf(error), id);
  await recordAdminActivity(supabase, "content.seasonal_theme_update", { type: "theme", id, label: name }, { activation, audience, priority });

  if (form.get("intent") === "publish") {
    const published = await supabase.rpc("admin_seasonal_theme_action", { target: id, action: "publish" });
    if (published.error) back(problemOf(published.error), id);
    await recordAdminActivity(supabase, "content.seasonal_theme_publish", { type: "theme", id, label: name });
    back("published", id);
  }
  back("saved", id);
}

const actionMessages = {
  publish: "published", pause: "paused", resume: "resumed", activate: "activated", deactivate: "deactivated",
  duplicate: "duplicated", delete: "deleted", restore: "restored",
} as const;

/** Row buttons: publish, pause, resume, activate, deactivate, duplicate, delete, restore. */
export async function seasonalThemeAction(form: FormData) {
  const supabase = await admin();
  const id = text(form, "id");
  const action = text(form, "action") as keyof typeof actionMessages;
  const label = text(form, "label").slice(0, 80);
  const from = text(form, "from") === "editor" ? id : undefined;
  if (!UUID.test(id) || !(action in actionMessages)) back("invalid", from);
  if (action === "delete" && form.get("confirm") !== "on") back("confirm", from);
  const revision = action === "restore" ? Math.round(Number(form.get("revision"))) : null;
  if (action === "restore" && !(revision && revision > 0)) back("invalid", from);

  const { data, error } = await supabase.rpc("admin_seasonal_theme_action", { target: id, action, requested_revision: revision });
  if (error) back(problemOf(error), from);
  await recordAdminActivity(supabase, `content.seasonal_theme_${action}`, { type: "theme", id, label }, revision ? { revision } : undefined);
  if (action === "duplicate" && typeof data === "string") back(actionMessages.duplicate, data);
  back(actionMessages[action], action === "delete" ? undefined : from);
}
