import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformAdminAccess } from "@/lib/platform-account";
import { deleteAdminStore } from "../../../actions";
import SidebarIcon from "@/components/ui/sidebar-icon";
import "../../../admin-list.css";
import Toast from "@/components/ui/toast";

export default async function DeleteStore({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ message?: string }> }) {
  const { storeId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(storeId)) notFound();
  const supabase = await createClient();
  await requirePlatformAdminAccess(supabase);
  const [{ data: store, error }, query] = await Promise.all([supabase.from("stores").select("id, name, slug").eq("id", storeId).maybeSingle(), searchParams]);
  if (error) return <main className="admin-content ui-page"><p className="ui-alert ui-alert-danger" role="alert">Không tải được cửa hàng.</p><Link className="ui-link" href="/admin/stores">Về danh sách cửa hàng</Link></main>;
  if (!store) notFound();
  const errors: Record<string, string> = { "has-records": "Không thể xóa cửa hàng đã có đơn hàng, đánh giá hoặc dữ liệu liên quan cần lưu giữ.", confirmation: "Tên xác nhận không khớp.", failed: "Chưa xóa được cửa hàng. Kiểm tra migration quản lý cửa hàng và dữ liệu liên quan." };
  return <main className="admin-content ui-page">
    <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href={`/admin/stores/${store.id}`}><SidebarIcon name="arrowLeft" />{store.name}</Link>
    <header className="ui-page-head"><div><h1>Xóa cửa hàng</h1><p className="ui-page-meta">{store.name} (/{store.slug})</p></div></header>
    {query.message && <Toast message={errors[query.message] ?? errors.failed} variant="error" />}
    <section className="ui-card">
      <form className="al-form" action={deleteAdminStore}>
        <input type="hidden" name="store_id" value={store.id} />
        <p className="ui-alert ui-alert-danger">Thao tác này xóa cửa hàng cùng dữ liệu phụ thuộc và không thể hoàn tác. Cửa hàng có đơn hàng hoặc đánh giá sẽ không thể xóa. Ảnh đã tải lên kho lưu trữ không tự động bị xóa.</p>
        <label className="ui-field">Nhập chính xác tên cửa hàng để xác nhận<input className="ui-input" name="confirmation_name" required autoComplete="off" placeholder={store.name} /></label>
        <div className="al-form-actions"><button className="ui-btn ui-btn-danger" type="submit">Xóa cửa hàng</button><Link className="ui-btn" href={`/admin/stores/${store.id}`}>Hủy</Link></div>
      </form>
    </section>
  </main>;
}
