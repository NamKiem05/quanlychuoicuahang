import SidebarIcon from "@/components/ui/sidebar-icon";
import Link from "next/link";
import ThemeCover from "@/components/ui/theme-cover";
import Toast from "@/components/ui/toast";
import ThemeBuilder from "@/components/ui/theme-builder";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { defaultThemeManifest, readThemeManifest, themeFamilies, themeIdPattern } from "@/lib/theme-studio";
import { readBlockAppearance, readBuilderBlock, type BuilderTemplate } from "@/lib/theme-pages";
import { autosaveThemeDraft, manageTheme, updateThemeAdmin } from "./actions";
import { uploadStudioImage } from "./studio-image-action";
import "./themes.css";
import "./theme-editor-blue.css";

const messages: Record<string, string> = {
  saved: "Đã lưu bản nháp.", published: "Đã phát hành phiên bản.", archived: "Đã ngừng phân phối mẫu.",
  failed: "Chưa thực hiện được. Kiểm tra dữ liệu hoặc migration.", invalid: "Dữ liệu chưa hợp lệ.",
  conflict: "Bản nháp vừa được thay đổi. Hãy kiểm tra phiên bản mới rồi lưu lại.", license: "Đã cập nhật giấy phép.",
};
const money = (amount: number) => amount ? `${amount.toLocaleString("vi-VN")} ₫` : "Miễn phí";

export default async function ThemesCatalog({ searchParams, mode = "catalog", editorOnly = false }: { searchParams: Promise<Record<string, string | undefined>>; mode?: "catalog" | "studio" | "pages" | "marketplace"; editorOnly?: boolean }) {
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const base = mode === "catalog" ? "/admin/themes" : "/admin/themes/" + mode;
  const id = query.edit && themeIdPattern.test(query.edit) ? query.edit : null;
  const text = typeof query.q === "string" ? query.q.trim().replace(/[^\p{L}\p{M}\p{N} -]/gu, "").slice(0, 80) : "";
  const status = ["draft", "published", "archived"].includes(query.status ?? "") ? query.status : undefined;
  const family = typeof query.family === "string" && Object.hasOwn(themeFamilies, query.family) ? query.family : null;
  const price = query.price === "free" || query.price === "paid" ? query.price : null;
  const marketplaceTheme = mode === "marketplace" && query.theme && themeIdPattern.test(query.theme) ? query.theme : null;
  const page = typeof query.page === "string" && /^\d{1,5}$/.test(query.page) ? Math.max(1, Number(query.page)) : 1;
  const list = supabase.from(mode === "marketplace" ? "admin_theme_marketplace_view" : "storefront_template_catalog").select("id,name,theme_slug,primary_family,lifecycle,price_vnd,created_at,created_by,preview_url,is_enabled,updated_at", { count: "exact" });
  if (text) list.ilike("name", `%${text}%`);
  if (mode === "marketplace") list.eq("lifecycle", "published");
  if (marketplaceTheme) list.eq("id", marketplaceTheme);
  if (status && mode !== "marketplace") list.eq("lifecycle", status);
  if (family) list.eq("primary_family", family);
  if (price === "free") list.eq("price_vnd", 0);
  if (price === "paid") list.gt("price_vnd", 0);
  const [catalog, draft, releases, policy, orders, templateResult] = await Promise.all([
    editorOnly ? null : list.order("created_at", { ascending: query.order === "oldest" }).order("id").range((page - 1) * 20, page * 20 - 1),
    id ? supabase.from("storefront_template_catalog").select("id,name,theme_slug,description,primary_family,compatible_families,price_vnd,preview_url,draft,draft_revision,lifecycle").eq("id", id).maybeSingle() : null,
    id ? supabase.from("storefront_theme_versions").select("id,version,published_at").eq("theme_id", id).order("release_no", { ascending: false }).limit(20) : null,
    supabase.from("storefront_theme_policy").select("disabled_components,deprecated_components,max_custom_pages").maybeSingle(),
    mode === "marketplace" ? supabase.from("storefront_theme_purchases").select("id,transfer_code,amount_vnd,confirmed_at").order("created_at", { ascending: false }).limit(8) : null,
    mode === "studio" && id ? supabase.from("storefront_component_templates").select("id,name,builder,appearance").order("created_at", { ascending: false }).limit(100) : null,
  ]);
  const templates: BuilderTemplate[] = [];
  for (const item of templateResult?.data ?? []) {
    const builder = readBuilderBlock(item.builder);
    if (builder) templates.push({ id: item.id, name: item.name, builder, appearance: readBlockAppearance(item.appearance) ?? undefined });
  }
  const row = draft?.data;
  const overview = catalog?.data?.length ? await supabase.rpc("admin_theme_overview", { themes: catalog.data.map(item => item.id) }) : null;
  const statistics = new Map<string, { version: string | null; purchases: number; active_stores: number }>();
  for (const item of overview?.data ?? []) statistics.set(item.id, item);
  const distribution = mode === "marketplace" && catalog?.data?.length ? await supabase.rpc("admin_theme_distribution_stats", { themes: catalog.data.map(item => item.id) }) : null;
  const claims = new Map<string, number>((distribution?.data ?? []).map((item: {id:string;claims:number}) => [item.id,item.claims]));
  // Creating and copying themes happens in the library wizard; this workspace only edits an existing theme.
  const showStudio = Boolean(id);
  const pagination = new URLSearchParams();
  if (text) pagination.set("q", text);
  if (status) pagination.set("status", status);
  if (family) pagination.set("family", family);
  if (price) pagination.set("price", price);
  if (marketplaceTheme) pagination.set("theme", marketplaceTheme);
  if (query.order === "oldest") pagination.set("order", "oldest");
  function pageHref(next: number) { const params = new URLSearchParams(pagination); params.set("page", String(next)); return base + "?" + params; }
  return <main className={`admin-content themes-page${editorOnly ? " theme-editor-blue" : ""}`}>
    {!editorOnly && <header className="themes-heading"><span className="theme-heading-icon"><SidebarIcon name="appearance" /></span><div><h1 className="admin-page-title">{{catalog:"Kho giao diện",studio:"Theme Studio",pages:"Quản lý trang",marketplace:"Marketplace"}[mode]}</h1></div><Link className="theme-primary" href="/admin/themes/studio?create=1"><span aria-hidden="true">+</span> Tạo giao diện</Link></header>}
    {typeof query.message === "string" && Object.hasOwn(messages, query.message) && <Toast message={messages[query.message]} variant={["failed", "invalid", "conflict"].includes(query.message) ? "error" : "success"} />}
    {showStudio && mode !== "marketplace" && <section className="themes-create theme-workspace">
      {(!editorOnly || !row) && <header className="theme-section-heading"><h2>{row?.name ?? "Giao diện"}</h2><Link href="/admin/themes">Về danh sách</Link></header>}
      {!row ? <p role="alert">Không tìm thấy giao diện hoặc chưa cài migration.</p> : <>
        {/* Content only: name, slug, price, families and images are edited in the library (saveLibraryTheme). */}
        <div className="theme-form" key={`${id}:${row.draft_revision}`}>
          <ThemeBuilder key={query.page} initial={readThemeManifest(row?.draft) ?? defaultThemeManifest} family={row?.primary_family} disabledComponents={policy.data?.disabled_components} deprecatedComponents={policy.data?.deprecated_components}
            maxCustomPages={policy.data?.max_custom_pages} autosave={id && row ? { id, revision: row.draft_revision, save: autosaveThemeDraft } : undefined}
            studio={mode === "studio" && id ? { pages: `/admin/themes/pages?edit=${id}`,
              components: `/admin/themes/components?family=${row?.primary_family ?? "general"}`, upload: uploadStudioImage.bind(null, id),
              templates, initialPage: query.page && themeIdPattern.test(query.page) ? query.page : undefined,
              visualEditor: editorOnly && row ? { title: row.name, publishHref: `/admin/themes/versions?theme=${id}&publish=1#version-publish`,
                detailsHref: `/admin/themes?edit=${id}` } : undefined } : undefined} />
        </div>
        {id && row && <div className="theme-release-tools">
          {mode === "studio" ? (!editorOnly && <p>Phát hành tạo snapshot mới từ bản nháp đã lưu. <Link href={`/admin/themes/versions?theme=${id}&publish=1#version-publish`}>Kiểm tra và phát hành</Link></p>) :
          <form action={manageTheme} className="theme-form"><input type="hidden" name="theme" value={id} /><input type="hidden" name="revision" data-theme-revision defaultValue={row.draft_revision} />
            <label>Phiên bản bản nháp đã lưu<input name="version" placeholder="1.0.0" required pattern="[0-9]{1,4}[.][0-9]{1,4}[.][0-9]{1,4}" /></label>
            <button className="theme-primary" name="operation" value="publish">Phát hành</button>
          </form>}
          {row.lifecycle !== "archived" && <form action={manageTheme} className="theme-form"><input type="hidden" name="theme" value={id} /><input type="hidden" name="revision" value={row.draft_revision} />
            <label><input type="checkbox" name="confirm" value="yes" required /> Xác nhận ngừng phân phối</label>
            <button name="operation" value="archive">Ngừng phân phối</button>
          </form>}
        </div>}
        {releases?.data?.length ? <p>Phiên bản đã phát hành · {releases.data.map(release => release.version).join(", ")}</p> : null}
      </>}
    </section>}
    {catalog && <section className="theme-catalog" aria-label="Danh mục giao diện">
    <header className="theme-section-heading"><h2>Danh mục giao diện</h2>{catalog.count != null && <span>{catalog.count.toLocaleString("vi-VN")} giao diện</span>}</header>
    <form method="get" className="themes-filters">
      {marketplaceTheme && <input type="hidden" name="theme" value={marketplaceTheme} />}
      <label>Tìm tên<input name="q" defaultValue={text} /></label>
      {mode !== "marketplace" && <label>Trạng thái<select name="status" defaultValue={status}><option value="">Tất cả</option><option value="draft">Bản nháp</option><option value="published">Đã phát hành</option><option value="archived">Ngừng phân phối</option></select></label>}
      <label>Ngành hàng<select name="family" defaultValue={family ?? ""}><option value="">Tất cả</option>{Object.entries(themeFamilies).map(([key,value]) => <option key={key} value={key}>{value}</option>)}</select></label>
      <label>Giá<select name="price" defaultValue={price ?? ""}><option value="">Tất cả</option><option value="free">Miễn phí</option><option value="paid">Trả phí</option></select></label>
      <label>Sắp xếp<select name="order" defaultValue={query.order}><option value="">Mới nhất</option><option value="oldest">Cũ nhất</option></select></label><button>Tìm</button>
    </form>
    {marketplaceTheme && <Link href="/admin/themes/marketplace">Xem toàn bộ Marketplace</Link>}
    {catalog.error ? <p role="alert">Chưa tải được danh mục. Kiểm tra migration Theme Studio.</p> : <>
      <div className="themes-grid">{catalog.data?.map(item => {
        const stats = statistics.get(item.id);
        return <article className="theme-card" key={item.id}>
          <ThemeCover image={item.preview_url} family={item.primary_family} />
          <div className="theme-card-body"><div className="theme-card-heading"><h2>{item.name}</h2><span className="theme-badge" data-status={item.lifecycle}>{item.lifecycle === "published" ? "Đã phát hành" : item.lifecycle === "archived" ? "Ngừng phân phối" : "Bản nháp"}</span></div>
            <p>{themeFamilies[item.primary_family as keyof typeof themeFamilies]} · {money(item.price_vnd)}{stats?.version ? ` · v${stats.version}` : ""}</p>
            {stats && <p>{stats.purchases} lượt mua · {stats.active_stores} cửa hàng đang dùng</p>}
            {mode === "marketplace" && <p>{item.is_enabled ? "Hiển thị trên Marketplace" : "Đã gỡ khỏi Marketplace"}{claims.has(item.id) ? ` · ${claims.get(item.id)} lượt nhận miễn phí` : ""}</p>}
            <small>Cập nhật {new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(item.updated_at))}</small>
            <div className="theme-card-actions"><Link className="theme-primary" href={mode === "pages" ? `/admin/themes/pages?edit=${item.id}` : `/admin/themes/studio/${item.id}`}>{mode === "pages" ? "Quản lý trang" : "Chỉnh sửa giao diện"}</Link><Link className="theme-secondary" href={"/admin/themes?copy=" + item.id}>Nhân bản</Link></div>
            <Link href={"/admin/themes/versions?theme=" + item.id}>Chi tiết phiên bản</Link>
            {item.lifecycle === "published" && <form action={updateThemeAdmin} className="theme-form"><input type="hidden" name="theme" value={item.id} /><input type="hidden" name="view" value={mode} /><button className="theme-secondary" name="command" value={item.is_enabled ? "hide" : "show"}>{item.is_enabled ? "Gỡ khỏi Marketplace" : "Đưa lên Marketplace"}</button></form>}
            {item.lifecycle === "draft" && <details className="theme-delete"><summary>Xóa bản nháp</summary><form action={updateThemeAdmin}><input type="hidden" name="theme" value={item.id} /><label><input type="checkbox" name="confirm" value="yes" required /> Xác nhận xóa</label><button name="command" value="delete">Xóa bản nháp</button></form></details>}
          </div>
        </article>;
      })}</div>
      {!catalog.data?.length && <p>Chưa có giao diện phù hợp.</p>}
      <nav className="theme-studio-tools" aria-label="Phân trang">{page > 1 && <Link href={pageHref(page-1)}>Trang trước</Link>}{page*20 < (catalog.count ?? 0) && <Link href={pageHref(page+1)}>Trang sau</Link>}</nav>
    </>}
    </section>}
    {mode === "marketplace" && <section className="themes-create">
      <header className="theme-section-heading"><h2>Đơn mua gần đây</h2><Link href="/admin/themes/licenses">Mở đối soát</Link></header>
      {orders?.error ? <p role="alert">Chưa tải được đơn mua.</p> : orders?.data?.length ? <ul>{orders.data.map(order => <li key={order.id}>{order.transfer_code} · {money(order.amount_vnd)} · {order.confirmed_at ? "Đã xác nhận" : "Chờ đối soát"}</li>)}</ul> : <p>Chưa có đơn mua.</p>}
    </section>}
  </main>;
}
