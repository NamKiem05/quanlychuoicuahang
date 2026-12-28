import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { createClient } from "@/lib/supabase/server";
import { myPlatformPermissions, requirePlatformPermission } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import StoreActions from "./store-actions";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StoreBadge, { storeStatusLabels } from "./store-badge";
import "../admin-list.css";

export const metadata: Metadata = { title: "Quản lý cửa hàng | Quản trị" };

const messages: Record<string, string> = {
  "invalid-status": "Trạng thái được chọn không hợp lệ.",
  "status-update-failed": "Chưa cập nhật được trạng thái cửa hàng.",
  "status-updated": "Đã cập nhật trạng thái cửa hàng.",
  "store-deleted": "Đã xóa cửa hàng và lưu lịch sử thao tác.",
};

export default async function AdminStoresPage({ searchParams }: PageProps<"/admin/stores">) {
  const query = await searchParams;
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "stores.view");
  const permissions = await myPlatformPermissions(supabase);
  const canManage = hasPermission(permissions, "stores.manage");
  const canDelete = hasPermission(permissions, "admin");
  const search = (typeof query.q === "string" ? query.q : "")
    .trim()
    .replace(/[^\p{L}\p{N}\s+.-]/gu, "")
    .slice(0, 60)
    .trim();
  const validStatuses = Object.keys(storeStatusLabels);
  const filterStatus = typeof query.status === "string" && validStatuses.includes(query.status) ? query.status : "";
  let storesQuery = supabase
    .from("stores")
    .select("id, name, slug, status, phone, address, logo_url, created_at")
    .order("created_at", { ascending: false });
  if (search) storesQuery = storesQuery.or(`name.ilike.%${search}%,slug.ilike.%${search}%,phone.ilike.%${search}%`);
  if (filterStatus) storesQuery = storesQuery.eq("status", filterStatus);
  const [storesResult, ...stats] = await Promise.all([
    storesQuery,
    supabase.from("stores").select("id", { count: "exact", head: true }),
    ...validStatuses.map((status) => supabase.from("stores").select("id", { count: "exact", head: true }).eq("status", status)),
  ]);
  const { data: stores, error } = storesResult;

  const storeRows = stores ?? [];
  const ratingsResult = storeRows.length
    ? await supabase.rpc("store_review_summaries", { p_store_ids: storeRows.map((store) => store.id) })
    : { data: [], error: null };
  const ratings = new Map(((ratingsResult.data ?? []) as StoreRatingSummary[]).map((row) => [row.store_id, row]));
  const message = typeof query.message === "string" ? messages[query.message] : undefined;
  const filtered = Boolean(search || filterStatus);

  const tabs = [
    { status: "", label: "Tất cả", result: stats[0] },
    ...validStatuses.map((status, index) => ({ status, label: storeStatusLabels[status], result: stats[index + 1] })),
  ];
  const href = (status: string) => {
    const params = new URLSearchParams({ ...(search && { q: search }), ...(status && { status }) }).toString();
    return "/admin/stores" + (params && `?${params}`);
  };

  return (
    <div className="admin-content ui-page">
      <header className="ui-page-head">
        <div>
          <h1>Cửa hàng</h1>
          <p className="ui-page-meta">Duyệt gian hàng mới, tạm dừng hoặc khóa cửa hàng trên nền tảng.</p>
        </div>
        <div className="ui-page-actions"><a className="ui-btn" href="/admin/stores/export" download title="Tất cả cửa hàng, không theo bộ lọc"><SidebarIcon name="download" />Xuất CSV</a></div>
      </header>
      <Toast message={message} variant={typeof query.message === "string" ? toastVariantForMessage(query.message) : "success"} />
      {error && <p className="ui-alert ui-alert-danger" role="alert">Không đọc được danh sách cửa hàng. Kiểm tra quyền truy cập cơ sở dữ liệu.</p>}

      <section className="ui-card" aria-label="Danh sách cửa hàng">
        <nav className="ui-segmented" aria-label="Lọc theo trạng thái">
          {tabs.map(({ status, label, result }) => <Link key={label} href={href(status)} aria-current={filterStatus === status ? "page" : undefined}>
            {label} <span className="ui-count" title={result.error ? "Không tải được số liệu" : "Toàn hệ thống"}>{result.error || result.count === null ? "—" : result.count.toLocaleString("vi-VN")}</span>
          </Link>)}
        </nav>
        <form className="al-tools" method="get" role="search">
          {filterStatus && <input type="hidden" name="status" value={filterStatus} />}
          <label className="ui-field al-search">Tìm cửa hàng<input className="ui-input" type="search" name="q" maxLength={60} defaultValue={search} placeholder="Tên, đường dẫn hoặc số điện thoại" /></label>
          <button className="ui-btn" type="submit">Tìm</button>
          {filtered && <Link className="ui-link" href="/admin/stores">Xóa bộ lọc</Link>}
        </form>

        {storeRows.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Cửa hàng</th><th scope="col">Liên hệ</th><th scope="col">Đánh giá</th><th scope="col">Ngày tạo</th><th scope="col">Trạng thái</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>{storeRows.map((store) => <tr key={store.id}>
            <td><div className="al-who">
              <span className="al-logo" aria-hidden="true">{store.logo_url ? <Image src={store.logo_url} width={36} height={36} alt="" unoptimized /> : store.name.trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"}</span>
              <div><Link href={`/admin/stores/${store.id}`}>{store.name}</Link><small>/{store.slug}</small></div>
            </div></td>
            <td>{store.phone || <span className="al-muted">Chưa có số điện thoại</span>}{store.address && <small className="al-clip" title={store.address}>{store.address}</small>}</td>
            <td><StoreRating rating={ratings.get(store.id)} failed={Boolean(ratingsResult.error)} /></td>
            <td className="al-nowrap">{new Date(store.created_at).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</td>
            <td><StoreBadge status={store.status} /></td>
            <td className="al-end"><StoreActions storeId={store.id} storeName={store.name} status={store.status} search={search} filterStatus={filterStatus} canManage={canManage} canDelete={canDelete} /></td>
          </tr>)}</tbody>
        </table></div> : !error && <div className="ui-empty">
          <b>{filtered ? "Không tìm thấy cửa hàng phù hợp" : "Chưa có cửa hàng nào"}</b>
          <p>{filtered ? "Thử từ khóa khác hoặc xóa bộ lọc." : "Cửa hàng mới sẽ xuất hiện tại đây sau khi chủ quán đăng ký."}</p>
        </div>}
      </section>
      {filtered && storeRows.length > 0 && <p className="ui-note">{storeRows.length.toLocaleString("vi-VN")} cửa hàng khớp bộ lọc.</p>}
    </div>
  );
}

type StoreRatingSummary = { store_id: string; review_count: number; average_rating: number | string | null };

function StoreRating({ rating, failed }: { rating?: StoreRatingSummary; failed: boolean }) {
  if (failed) return <span className="al-muted">—</span>;
  if (!rating || !rating.review_count) return <span className="al-muted">Chưa có đánh giá</span>;
  return <><b>{Number(rating.average_rating ?? 0).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}/5</b><small>{Number(rating.review_count).toLocaleString("vi-VN")} đánh giá</small></>;
}
