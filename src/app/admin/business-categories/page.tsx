import Link from "next/link";
import { themeFamilies } from "@/lib/theme-studio";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { deleteBusinessCategory } from "./actions";
import CategoryFormButton from "./category-form";
import { setCategoryModule } from "./module-actions";
import { merchandiseModeLabels, type MerchandiseMode } from "@/lib/merchandise-mode";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import Pager from "@/components/ui/pager";
import "../admin-list.css";
import Toast from "@/components/ui/toast";

export const metadata = { title: "Danh mục ngành hàng | Quản trị" };
type Category = { id: string; name: string; slug: string; description: string; created_at: string; merchandise_mode: MerchandiseMode; theme_family: keyof typeof themeFamilies };
const pageSize = 25;
const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });
const messages: Record<string, string> = {
  created: "Đã thêm ngành hàng.", updated: "Đã cập nhật ngành hàng.", deleted: "Đã xóa ngành hàng.",
  invalid: "Thông tin chưa hợp lệ. Tên cần có ít nhất hai ký tự và tạo được mã ngành hàng.",
  duplicate: "Tên hoặc mã ngành hàng đã tồn tại. Hãy chọn tên khác.",
  failed: "Chưa thực hiện được thao tác. Kiểm tra cơ sở dữ liệu và thử lại.",
  used: "Không thể xóa ngành hàng đang được cửa hàng sử dụng.",
  "module-updated": "Đã cập nhật module theo ngành hàng.",
  "module-failed": "Không cập nhật được module theo ngành hàng.",
};

export default async function BusinessCategoriesPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; message?: string }> }) {
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const search = typeof query.q === "string" ? query.q.trim().replace(/[^\p{L}\p{N}\s.-]/gu, "").slice(0, 80) : "";
  const page = typeof query.page === "string" && /^[1-9]\d{0,5}$/.test(query.page) ? Number(query.page) : 1;
  const start = (page - 1) * pageSize;
  let request = supabase.from("business_categories").select("id, name, slug, description, created_at, merchandise_mode, theme_family", { count: "exact" }).order("name").order("id").range(start, start + pageSize - 1);
  if (search) request = request.or(`name.ilike.%${search}%,slug.ilike.%${search}%`);
  const result = await request;
  const rows = (result.data ?? []) as Category[];
  const [moduleResult, categoryModuleResult] = await Promise.all([supabase.from("platform_modules").select("code,name,default_enabled").order("name"), supabase.from("business_category_module_settings").select("category_id,module_code,enabled")]);
  const message = query.message ? messages[query.message] : undefined;
  function pageHref(next: number) { const params = new URLSearchParams({ page: String(next) }); if (search) params.set("q", search); return `/admin/business-categories?${params}`; }
  const moduleFailed = Boolean(moduleResult.error || categoryModuleResult.error);
  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div><h1>Danh mục ngành hàng</h1><p className="ui-page-meta">Loại nghiệp vụ và module mặc định cho các ngành hàng của GrowDesk.</p></div>
      <div className="ui-page-actions"><CategoryFormButton families={themeFamilies} className="ui-btn ui-btn-primary" /></div>
    </header>
    {message && <Toast message={message} variant={["created", "updated", "deleted", "module-updated"].includes(query.message ?? "") ? "success" : "error"} />}
    {result.error && <p className="ui-alert ui-alert-danger" role="alert">Không tải được danh mục. Cần chạy migration 202611180008_business_categories.sql và kiểm tra quyền quản trị.</p>}
    {moduleFailed && <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được cấu hình module. Cần chạy migration 202611180037_category_modules.sql.</p>}
    {!result.error && <section className="ui-card" aria-label="Danh sách ngành hàng">
      <form className="al-tools al-tools-first" method="get" role="search">
        <label className="ui-field al-search">Tìm ngành hàng<input className="ui-input" type="search" name="q" maxLength={80} defaultValue={search} placeholder="Tên hoặc mã ngành hàng" /></label>
        <button className="ui-btn" type="submit">Tìm</button>
        {search && <Link className="ui-link" href="/admin/business-categories">Xóa tìm kiếm</Link>}
      </form>
      {rows.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
        <thead><tr><th scope="col">Ngành hàng</th><th scope="col">Loại nghiệp vụ</th><th scope="col">Nhóm giao diện</th>{!moduleFailed && <th scope="col">Module mặc định</th>}<th scope="col">Ngày tạo</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>{rows.map((category) => <tr key={category.id}>
          <td><b>{category.name}</b><small>{category.slug}</small>{category.description && <small>{category.description}</small>}</td>
          <td>{merchandiseModeLabels[category.merchandise_mode] ?? "Dùng chung"}</td>
          <td>{themeFamilies[category.theme_family] ?? "—"}</td>
          {!moduleFailed && <td>{moduleResult.data?.map((module) => {
            const enabled = categoryModuleResult.data?.find((item) => item.category_id === category.id && item.module_code === module.code)?.enabled ?? module.default_enabled;
            return <form className="bc-module" action={setCategoryModule} key={module.code}>
              <input type="hidden" name="category_id" value={category.id} /><input type="hidden" name="module" value={module.code} /><input type="hidden" name="enabled" value={String(!enabled)} />
              <span>{module.name}</span><span className={`ui-badge${enabled ? " ui-badge-success" : ""}`}>{enabled ? "Đang bật" : "Đã tắt"}</span>
              <button className="ui-link" type="submit" aria-label={`${enabled ? "Tắt" : "Bật"} ${module.name} cho ${category.name}`}>{enabled ? "Tắt" : "Bật"}</button>
            </form>;
          })}</td>}
          <td className="al-nowrap">{dateFormat.format(new Date(category.created_at))}</td>
          <td className="al-end">
            <CategoryFormButton category={category} families={themeFamilies} className="ui-btn ui-btn-sm" />
            <form action={deleteBusinessCategory}><input type="hidden" name="id" value={category.id} /><input type="hidden" name="confirm_delete" value="yes" />
              <ConfirmSubmit className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-danger-quiet" danger label={`Xóa ${category.name}`} confirmLabel="Xóa ngành hàng" message={`Xóa ngành hàng "${category.name}"? Ngành đang được cửa hàng sử dụng sẽ không xóa được.`}>Xóa</ConfirmSubmit></form>
          </td>
        </tr>)}</tbody>
      </table></div> : <div className="ui-empty"><b>{search ? "Không tìm thấy ngành hàng phù hợp" : "Chưa có ngành hàng"}</b><p>{search ? "Thử từ khóa khác hoặc xóa tìm kiếm." : "Thêm ngành hàng đầu tiên để chủ cửa hàng chọn khi tạo cửa hàng."}</p></div>}
      <Pager page={page} pages={Math.max(page, Math.ceil((result.count ?? 0) / pageSize))} total={result.count ?? 0} unit="ngành hàng" href={pageHref} />
    </section>}
    <p className="ui-note">Module mặc định áp dụng cho các cửa hàng thuộc ngành này, trừ cửa hàng có cấu hình riêng.</p>
  </main>;
}
