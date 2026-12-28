import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { updateAdminStoreProfile } from "../../../actions";
import { assignStoreCategory } from "../../category-actions";
import { featureEnabled } from "@/lib/mvp-features";
import SidebarIcon from "@/components/ui/sidebar-icon";
import "../../../admin-list.css";

export default async function EditStore({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ message?: string }> }) {
  const { storeId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(storeId)) notFound();
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "stores.manage");
  const [{ data: store, error }, categories, query] = await Promise.all([supabase.from("stores").select("id, name, slug, phone, address, description, business_category_id").eq("id", storeId).maybeSingle(), (featureEnabled("retail") ? supabase.from("business_categories").select("id,name") : supabase.from("business_categories").select("id,name").eq("merchandise_mode", "food")).order("name"), searchParams]);
  if (error) return <main className="admin-content ui-page"><p className="ui-alert ui-alert-danger" role="alert">Không tải được cửa hàng.</p><Link className="ui-link" href="/admin/stores">Về danh sách cửa hàng</Link></main>;
  if (!store) notFound();
  const messages: Record<string, string> = {
    "category-updated": "Đã cập nhật ngành hàng.",
    "category-invalid": "Hãy chọn ngành hàng hợp lệ.",
    "category-failed": "Chưa cập nhật được ngành hàng. Kiểm tra migration 202611180041.",
    invalid: "Thông tin chưa hợp lệ. Hãy kiểm tra các trường.",
  };
  const saved = query.message === "category-updated";
  return <main className="admin-content ui-page">
    <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href={`/admin/stores/${store.id}`}><SidebarIcon name="arrowLeft" />{store.name}</Link>
    <header className="ui-page-head"><div><h1>Chỉnh sửa cửa hàng</h1><p className="ui-page-meta">Cập nhật thông tin hiển thị cho khách hàng.</p></div></header>
    {query.message && <p className={`ui-alert ${saved ? "ui-alert-success" : "ui-alert-danger"}`} role={saved ? "status" : "alert"}>{messages[query.message] ?? "Chưa lưu được thông tin cửa hàng."}</p>}
    <section className="ui-card"><div className="ui-card-head"><div><h2>Thông tin cửa hàng</h2></div></div>
      <form className="al-form" action={updateAdminStoreProfile}>
        <input type="hidden" name="store_id" value={store.id} />
        <div className="ui-form-grid">
          <label className="ui-field"><span className="ui-required">Tên cửa hàng</span><input className="ui-input" name="name" defaultValue={store.name} required minLength={2} maxLength={120} /></label>
          <label className="ui-field">Số điện thoại<input className="ui-input" type="tel" name="phone" defaultValue={store.phone ?? ""} maxLength={30} /></label>
          <label className="ui-field ui-span-full">Địa chỉ<input className="ui-input" name="address" defaultValue={store.address ?? ""} maxLength={255} /></label>
          <label className="ui-field ui-span-full">Giới thiệu<textarea className="ui-textarea" name="description" defaultValue={store.description ?? ""} maxLength={2000} rows={4} /></label>
        </div>
        <p className="ui-note">Đường dẫn <b>/{store.slug}</b> không thay đổi được tại đây.</p>
        <div className="al-form-actions"><button className="ui-btn ui-btn-primary" type="submit">Lưu thay đổi</button><Link className="ui-btn" href={`/admin/stores/${store.id}`}>Hủy</Link></div>
      </form>
    </section>
    <section className="ui-card"><div className="ui-card-head"><div><h2>Ngành hàng</h2><p>Chọn ngành để cửa hàng hiển thị giao diện phù hợp. Các cấu hình module riêng vẫn được giữ.</p></div></div>
      {categories.error ? <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được danh mục ngành hàng.</p> : <form className="al-form" action={assignStoreCategory}>
        <input type="hidden" name="store_id" value={store.id} />
        <label className="ui-field"><span className="ui-required">Ngành hàng</span><select className="ui-select" name="category_id" required defaultValue={store.business_category_id ?? ""}><option value="" disabled>Chọn ngành hàng</option>{categories.data?.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <div className="al-form-actions"><button className="ui-btn" type="submit" disabled={!categories.data?.length}>Lưu ngành hàng</button></div>
      </form>}
    </section>
  </main>;
}
