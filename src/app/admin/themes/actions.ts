"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformAdminAccess } from "@/lib/platform-account";
import { readThemeManifest, themeFamilies, themeIdPattern } from "@/lib/theme-studio";
import { semanticThemeVersion } from "@/lib/theme-version-management";

function back(id = "", message = "failed", view = "studio"): never {
  if (view !== "pages" && themeIdPattern.test(id)) redirect(`/admin/themes/studio/${id}?${new URLSearchParams({ message })}`);
  redirect(`/admin/themes/${view === "pages" ? "pages" : "studio"}?${new URLSearchParams({ ...(id ? { edit: id } : {}), message })}`);
}

const autosaveRpc = "admin_autosave_theme";
const knownStatuses = ["Bad Request", "Unauthorized", "Forbidden", "Not Found", "Conflict", "Internal Server Error", "Bad Gateway", "Service Unavailable", "Gateway Timeout"];

function safeAutosaveError(error: unknown, status?: number) {
  const fields = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const code = typeof fields.code === "string" ? fields.code : "";
  const safeErrorCode = /^(?:[A-Z0-9]{5}|PGRST[A-Z0-9]{3}|session_(?:expired|not_found)|bad_jwt|refresh_token_(?:not_found|already_used))$/.test(code)
    ? code : undefined;
  const httpStatus = typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599 ? status : undefined;
  const transport = status === 0 || fields.name === "AbortError" ||
    (typeof fields.message === "string" && /^(?:TypeError: )?fetch failed\b/i.test(fields.message));
  // PostgREST text can echo SQL arguments or payload. Keep recognized signals, never the raw text.
  const safeText = (text: unknown) => {
    if (typeof text !== "string" || !text) return undefined;
    if (/schema cache/i.test(text)) return "schema_cache";
    if (/permission denied|not authorized/i.test(text)) return "permission_denied";
    if (/draft conflict/i.test(text)) return "draft_conflict";
    if (/invalid manifest/i.test(text)) return "invalid_manifest";
    if (/does not exist/i.test(text)) return "object_not_found";
    return "redacted";
  };
  return { safeErrorCode, httpStatus, transport, message: safeText(fields.message),
    details: safeText(fields.details), hint: safeText(fields.hint) };
}

export async function autosaveThemeDraft(theme: string, revision: number, value: unknown) {
  const requestId = crypto.randomUUID();
  const startedAt = performance.now();
  const themeId = typeof theme === "string" && themeIdPattern.test(theme) ? theme : undefined;
  let step = "validation";
  let rpcStarted = false;
  let accessFailureLogged = false;
  function trace(event: string, result: string, metadata: Record<string, unknown> = {}) {
    const entry = { requestId, themeId, timestamp: new Date().toISOString(), step: event,
      durationMs: Math.round(performance.now() - startedAt), result,
      ...(rpcStarted ? { rpc: autosaveRpc } : {}), ...metadata };
    const line = `theme.draft.save ${JSON.stringify(entry)}`;
    if (result === "failed") console.warn(line);
    else console.info(line);
  }
  function respond(result: { revision: number } | { error: string }) {
    trace("response_returned", "error" in result ? result.error : "passed");
    return result;
  }
  trace("action_received", "started");
  try {
    const config = readThemeManifest(value);
    if (!themeId || !Number.isSafeInteger(revision) || revision < 0 || !config) {
      trace("validation_failed", "failed", { errorClass: "invalid_input" });
      return respond({ error: "invalid" });
    }
    step = "server_client";
    const supabase = await createClient();
    trace("server_client_completed", "passed");
    await requirePlatformAdminAccess(supabase, (check, result, error, status) => {
      step = check;
      accessFailureLogged = result === "failed";
      trace(`${check}_${result}`, result, result === "failed" ? {
        errorClass: check === "session_check" ? "session_authentication" : "admin_authorization",
        ...safeAutosaveError(error, status),
      } : {});
    });
    step = "rpc";
    rpcStarted = true;
    trace("rpc_started", "started");
    const { data, error, status, statusText } = await supabase.rpc(autosaveRpc, { theme, expected_revision: revision, config });
    if (error || typeof data !== "number") {
      const { transport, ...metadata } = safeAutosaveError(error, status);
      trace("rpc_failed", "failed", { ...metadata, statusText: knownStatuses.includes(statusText) ? statusText : undefined,
        errorClass: transport ? "network_transport" : error ? "rpc_error" : "unexpected_rpc_result" });
      return respond({ error: error?.code === "40001" ? "conflict" :
        error?.code === "22023" || error?.code === "PT409" ? "invalid" : "unavailable" });
    }
    trace("rpc_completed", "passed", { httpStatus: status });
    return respond({ revision: data });
  } catch (error) {
    const { transport, ...metadata } = safeAutosaveError(error);
    const exceptionClass = error instanceof TypeError ? "TypeError" : error instanceof Error ? "Error" : "NonError";
    trace(accessFailureLogged ? "exception_caught" : `${step}_failed`, "failed", {
      ...metadata, failedStep: step, exceptionClass,
      errorClass: step === "session_check" ? "session_authentication" : step === "admin_check" ? "admin_authorization" :
        transport ? "network_transport" : "unexpected_exception",
    });
    if (step === "validation") throw error;
    return respond({ error: "unavailable" });
  }
}

export async function manageTheme(form: FormData) {
  const supabase = await createClient();
  await requirePlatformAdminAccess(supabase);
  const id = String(form.get("theme") ?? "");
  const revision = Number(form.get("revision"));
  const operation = form.get("operation");
  if ((id && !themeIdPattern.test(id)) || !Number.isSafeInteger(revision) || revision < 0) back();
  if (operation === "archive" && id) {
    if (form.get("confirm") !== "yes") back(id, "invalid");
    const { error } = await supabase.rpc("admin_archive_theme", { theme: id });
    if (error) back(id);
    revalidatePath("/dashboard/themes");
    back(id, "archived");
  }
  if (operation === "publish" && id) {
    const version = String(form.get("version") ?? "");
    if (!semanticThemeVersion.test(version)) back(id, "invalid");
    const { error } = await supabase.rpc("admin_publish_theme", { theme: id, expected_revision: revision, release_version: version });
    if (error) back(id, error.code === "40001" ? "conflict" : "failed");
    revalidatePath("/dashboard/themes");
    back(id, "published");
  }
  if (operation !== "save") back(id, "invalid");
  const title = String(form.get("title") ?? "").trim();
  const slug = String(form.get("slug") ?? "").trim();
  const summary = String(form.get("summary") ?? "").trim();
  const family = String(form.get("family") ?? "");
  const compatibility = [...new Set(form.getAll("compatibility").map(String))].filter(item => item !== family);
  const rawPrice = String(form.get("price") ?? "");
  const image = String(form.get("image") ?? "").trim();
  let config;
  try {
    config = readThemeManifest(JSON.parse(String(form.get("manifest") ?? "")));
    if (image) {
      const url = new URL(image);
      if (url.protocol !== "https:" || url.username || url.password) back(id, "invalid");
    }
  } catch { back(id, "invalid"); }
  if (!config || title.length < 2 || title.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80
    || summary.length > 1000 || !Object.hasOwn(themeFamilies, family)
    || compatibility.some(item => !Object.hasOwn(themeFamilies, item)) || !/^\d{1,9}$/.test(rawPrice)
    || Number(rawPrice) > 100_000_000 || image.length > 2048) back(id, "invalid");
  const { data, error } = await supabase.rpc("admin_save_theme", {
    theme: id || null, expected_revision: revision, title, slug, summary, family, compatibility,
    price: Number(rawPrice), image_url: image || null, config,
  });
  if (error || !data) back(id, error?.code === "40001" ? "conflict" : "failed");
  back(data, "saved", String(form.get("view")));
}

export async function manageThemeLicense(form: FormData) {
  const supabase = await createClient();
  await requirePlatformAdminAccess(supabase);
  const purchase = String(form.get("purchase") ?? "");
  const finish = (message: string): never => redirect(`/admin/themes/licenses?message=${message}`);
  if (purchase) {
    const number = String(form.get("amount") ?? "");
    const reference = String(form.get("reference") ?? "").trim().toUpperCase();
    if (!themeIdPattern.test(purchase) || !/^[1-9]\d{0,8}$/.test(number) || !/^[A-Z0-9][A-Z0-9 ./_-]{2,119}$/.test(reference)) finish("invalid");
    const { error } = await supabase.rpc("admin_confirm_theme_transfer", { purchase, received: Number(number), reference });
    if (error) finish("failed");
  } else {
    const command = form.get("command");
    const shop = String(form.get("store") ?? "");
    const theme = String(form.get("theme") ?? "");
    const reason = String(form.get("reason") ?? "").trim();
    // Revoking is destructive, so it must be requested explicitly rather than being the fallback.
    if ((command !== "grant" && command !== "revoke") || !themeIdPattern.test(shop) || !themeIdPattern.test(theme)
      || reason.length < 5 || reason.length > 500) finish("invalid");
    const { error } = await supabase.rpc(command === "grant" ? "admin_grant_free_theme" : "admin_revoke_theme_license", { shop, theme, reason });
    if (error) finish("failed");
  }
  revalidatePath("/dashboard/themes");
  finish("saved");
}

export async function updateThemeAdmin(form: FormData) {
  const supabase = await createClient();
  await requirePlatformAdminAccess(supabase);
  const command = form.get("command");
  const theme = String(form.get("theme") ?? "");
  const target = command === "policy" ? "/admin/themes/settings" :
    form.get("view") === "marketplace" ? "/admin/themes/marketplace" : "/admin/themes";
  let failed = true;
  if (command === "policy") {
    const rawLimit = form.get("max_custom_pages");
    const customPages = rawLimit ? Number(rawLimit) : NaN;
    if (Number.isInteger(customPages) && customPages >= 0 && customPages <= 16) {
      const { error } = await supabase.rpc("admin_update_theme_policy", { open_marketplace: form.has("marketplace_open"), custom_pages: customPages, blocked: null });
      failed = Boolean(error);
    }
  } else if (themeIdPattern.test(theme)) {
    if (command === "hide" || command === "show") {
      const { error } = await supabase.rpc("admin_theme_visibility", { theme, visible: command === "show" });
      failed = Boolean(error);
    } else if (command === "delete" && form.get("confirm") === "yes") {
      const { error } = await supabase.rpc("admin_delete_unreleased_theme", { theme });
      failed = Boolean(error);
    }
  }
  revalidatePath("/admin/themes", "layout");
  revalidatePath("/dashboard/themes");
  redirect(`${target}?message=${failed ? "failed" : "saved"}`);
}

export async function setThemeSupportPriority(form: FormData) {
  const supabase = await createClient();
  await requirePlatformAdminAccess(supabase);
  const ticket = String(form.get("ticket") ?? "");
  const level = String(form.get("level") ?? "");
  if (!themeIdPattern.test(ticket) || !["low","normal","high"].includes(level)) redirect("/admin/themes/support?message=failed");
  const { error } = await supabase.rpc("admin_theme_ticket_priority", { ticket, level });
  revalidatePath("/admin/themes/support");
  redirect(`/admin/themes/support?message=${error ? "failed" : "saved"}`);
}
