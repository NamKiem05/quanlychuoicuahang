import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { readLimitedJson } from "@/lib/http/read-limited-json";
import { liveSessionStatus } from "@/lib/platform-account";
import { createClient } from "@/lib/supabase/server";
import { changeThemePages, type PageCommand } from "@/lib/theme-page-management";
import { themePageKinds, type PageKind, type ThemePage } from "@/lib/theme-pages";
import { readThemeManifest, themeIdPattern } from "@/lib/theme-studio";
import { canonical, semanticThemeVersion } from "@/lib/theme-version-management";

function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: string, status: number) {
  return json({ error }, status);
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function writeError(code?: string) {
  if (code === "40001") return failure("Bản nháp đã thay đổi. Tải lại trước khi lưu.", 409);
  if (code === "23505") return failure("Phiên bản này đã tồn tại.", 409);
  if (code === "22023" || code === "23514" || code === "PT409") return failure("Cấu hình không hợp lệ hoặc vi phạm chính sách giao diện.", 422);
  if (code === "42501" || code === "PT401") return failure("Phiên làm việc không có quyền sửa giao diện.", 403);
  return failure("Chưa lưu được thay đổi.", 503);
}

type Operation = "list" | "get" | "create" | "edit" | "delete" | "publish";

export async function themePageRequest(request: Request, operation: Operation, themeId: string, pageId?: string) {
  if (!themeIdPattern.test(themeId) || (pageId !== undefined && !themeIdPattern.test(pageId))) {
    return failure("Mã giao diện hoặc trang không hợp lệ.", 400);
  }
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) return failure("Anh cần đăng nhập.", 401);
  const session = await liveSessionStatus(supabase);
  if (session === "expired") return failure("Phiên đăng nhập đã hết hạn.", 401);
  if (session !== "active") return failure("Chưa xác minh được phiên làm việc.", 503);
  const { data: isAdmin, error: authError } = await supabase.rpc("is_platform_admin");
  if (authError) return failure("Chưa xác minh được quyền quản trị.", 503);
  if (isAdmin !== true) return failure("Tài khoản không có quyền quản trị giao diện.", 403);

  const { data: theme, error } = await supabase.from("storefront_template_catalog")
    .select("draft,draft_revision,primary_family,lifecycle").eq("id", themeId).maybeSingle();
  if (error) return failure("Chưa tải được giao diện.", 503);
  if (!theme) return failure("Không tìm thấy giao diện.", 404);
  const manifest = readThemeManifest(theme.draft);
  if (!manifest) return failure("Cấu hình đã lưu không hợp lệ.", 422);
  const pages = manifest.pages ?? [];
  const page = pages.find(item => item.id.toLowerCase() === pageId?.toLowerCase());
  const revision = theme.draft_revision;
  if (pageId && !page) return failure("Không tìm thấy trang trong giao diện.", 404);
  if (operation === "list" || operation === "get") {
    const { data: versions, error: releaseError } = await supabase.from("storefront_theme_versions")
      .select("version,manifest").eq("theme_id", themeId).order("release_no", { ascending: false }).limit(1);
    if (releaseError) return failure("Chưa tải được phiên bản đã xuất bản.", 503);
    const release = versions?.[0];
    const published = release ? readThemeManifest(release.manifest) : null;
    const describe = (item: ThemePage) => {
      const existing = published?.pages?.find(entry => entry.id === item.id);
      return { ...item, status: !existing ? "draft" : JSON.stringify(canonical(existing)) === JSON.stringify(canonical(item)) ? "published" : "draft_changes" };
    };
    return json({ revision, lifecycle: theme.lifecycle, publishedVersion: release?.version ?? null, settings: manifest.settings, preset: manifest.preset,
      ...(page ? { page: describe(page) } : { pages: pages.map(describe) }) });
  }

  let body: unknown;
  try {
    body = await readLimitedJson(request, 256 * 1024);
  } catch (error) {
    return failure("Cần gửi dữ liệu JSON hợp lệ trong giới hạn 256 KB.", error instanceof Error && error.message === "BODY_TOO_LARGE" ? 413 : 400);
  }
  if (!record(body) || typeof body.revision !== "number" || !Number.isInteger(body.revision)
    || body.revision < 0 || body.revision > 2147483647) return failure("Revision không hợp lệ.", 400);
  if (body.revision !== revision) return writeError("40001");
  if (operation === "publish") {
    if (typeof body.version !== "string" || !semanticThemeVersion.test(body.version)) {
      return failure("Phiên bản cần có dạng 1.0.0.", 422);
    }
    const { data, error } = await supabase.rpc("admin_publish_theme", { theme: themeId, expected_revision: revision, release_version: body.version });
    if (error) return writeError(error.code);
    revalidatePath("/admin/themes", "layout");
    revalidatePath("/dashboard/themes");
    return json({ releaseId: data, version: body.version, revision: revision + 1 }, 201);
  }

  const { data: policy, error: policyError } = await supabase.from("storefront_theme_policy")
    .select("disabled_components,deprecated_components,max_custom_pages").maybeSingle();
  if (policyError || !policy) return failure("Chưa tải được chính sách giao diện.", 503);
  const id = page?.id ?? randomUUID();
  let command: PageCommand;
  if (operation === "delete") command = { type: "delete", id };
  else {
    const kind = page?.kind ?? (Object.hasOwn(body, "kind") ? body.kind : "custom");
    const title = Object.hasOwn(body, "title") ? body.title : page?.title;
    const slug = Object.hasOwn(body, "slug") ? body.slug : page?.slug ?? kind;
    const description = Object.hasOwn(body, "description") ? body.description : page?.description ?? "";
    const visible = Object.hasOwn(body, "visible") ? body.visible : page?.visible ?? true;
    if (typeof kind !== "string" || !Object.hasOwn(themePageKinds, kind) || (body.kind !== undefined && body.kind !== kind)
      || typeof title !== "string" || typeof slug !== "string" || typeof description !== "string" || typeof visible !== "boolean") {
      return failure("Tên, đường dẫn hoặc loại trang không hợp lệ.", 422);
    }
    command = { type: operation, id, fields: { kind: kind as PageKind, title: title.trim(), slug, description, visible, meta: page?.meta ?? {} } };
  }
  const now = new Date().toISOString();
  const result = changeThemePages(pages, command, { now, id: randomUUID,
    family: theme.primary_family, disabled: [...policy.disabled_components, ...policy.deprecated_components], maxCustomPages: policy.max_custom_pages,
  });
  if ("error" in result) return failure(result.error, 422);
  const updated = result.pages.map(item => item.id !== result.selected || !Object.hasOwn(body, "blocks")
    ? item : { ...item, blocks: body.blocks });
  const config = readThemeManifest({ ...manifest, schemaVersion: 2, pages: updated,
    ...(operation === "edit" && Object.hasOwn(body, "settings") ? { settings: body.settings } : {}),
    ...(operation === "edit" && Object.hasOwn(body, "preset") ? { preset: body.preset } : {}),
  });
  if (!config) return failure("Danh sách component hoặc thuộc tính không hợp lệ.", 422);
  const saved = await supabase.rpc("admin_autosave_theme", { theme: themeId, expected_revision: revision, config });
  if (saved.error || typeof saved.data !== "number") return writeError(saved.error?.code);
  revalidatePath("/admin/themes", "layout");
  return json({ revision: saved.data, page: config.pages?.find(item => item.id === result.selected) ?? null }, operation === "create" ? 201 : 200);
}
