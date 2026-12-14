import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { createClient } from "@/lib/supabase/server";
import { myPlatformPermissions, requirePlatformPermission } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import StoreActions from "./store-actions";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import "./store-stats.css";

export const metadata: Metadata = { title: "Quản lý cửa hàng | Quản trị" };

const messages: Record<string, string> = {
  "invalid-status": "Trạng thái được chọn không hợp lệ.",
  "status-update-failed": "Chưa cập nhật được trạng thái cửa hàng.",
  "status-updated": "Đã cập nhật trạng thái cửa hàng.",
  "store-deleted": "Đã xóa cửa hàng và lưu lịch sử thao tác.",
};

const statusLabels: Record<string, string> = {
  draft: "Chờ duyệt",
  active: "Đang hoạt động",
  paused: "Tạm dừng",
  suspended: "Đã khóa",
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
  const validStatuses = Object.keys(statusLabels);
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

  return (
    <div className="admin-content stores-page">
      <header className="stores-page-heading">
        <div className="dashboard-kicker">QUẢN LÝ KINH DOANH / CỬA HÀNG</div>
        <h1 className="admin-page-title">Quản lý cửa hàng</h1>
        <p className="dashboard-intro">Duyệt gian hàng mới, tạm dừng hoặc khóa cửa hàng trên nền tảng.</p>
      </header>
      <Toast message={message} variant={typeof query.message === "string" ? toastVariantForMessage(query.message) : "success"} />
      {error && <p className="admin-error" role="alert">Không đọc được danh sách cửa hàng. Kiểm tra quyền truy cập cơ sở dữ liệu.</p>}

      <section className="admin-store-statistics" aria-label="Thống kê cửa hàng toàn hệ thống">
        {[
          { label: "Tổng cửa hàng", status: "", icon: "▦", tone: "blue", result: stats[0] },
          { label: "Chờ duyệt", status: "draft", icon: "◷", tone: "orange", result: stats[1] },
          { label: "Đang hoạt động", status: "active", icon: "✓", tone: "green", result: stats[2] },
          { label: "Tạm dừng", status: "paused", icon: "Ⅱ", tone: "purple", result: stats[3] },
          { label: "Đã khóa", status: "suspended", icon: "⊘", tone: "red", result: stats[4] },
        ].map(({ label, status, icon, tone, result }) => <Link className={`admin-store-stat is-${tone}`} href={status ? `/admin/stores?status=${status}` : "/admin/stores"} key={label} aria-current={filterStatus === status && !search ? "true" : undefined}>
          <span className="admin-store-stat-icon" aria-hidden="true">{icon}</span><span className="admin-store-stat-copy"><small>{label}</small><strong>{result.error || result.count === null ? "—" : result.count.toLocaleString("vi-VN")}</strong><span>{result.error ? "Không tải được số liệu" : status ? "Bấm để lọc" : "Toàn hệ thống"}</span></span>
        </Link>)}
      </section>

      <form className="stores-filters" method="get" role="search">
        <label className="stores-search">
          <span>Tìm cửa hàng</span>
          <span className="stores-search-field"><span aria-hidden="true">⌕</span><input type="search" name="q" maxLength={60} defaultValue={search} placeholder="Tên, đường dẫn hoặc số điện thoại" /></span>
        </label>
        <label>
          <span>Trạng thái</span>
          <select name="status" defaultValue={filterStatus}>
            <option value="">Tất cả trạng thái</option>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <div className="stores-filter-actions">
          <button className="stores-filter-submit" type="submit">Lọc cửa hàng</button>
          {filtered && <Link href="/admin/stores">Xóa bộ lọc</Link>}
        </div>
      </form>

      <section className="stores-results" aria-labelledby="stores-results-title">
        <div className="stores-results-heading">
          <div><h2 id="stores-results-title">Danh sách cửa hàng</h2><p>{filtered ? "Đang hiển thị theo bộ lọc." : "Cửa hàng mới nhất hiển thị trước."}</p></div>
          <span>{storeRows.length.toLocaleString("vi-VN")} kết quả</span>
          <a className="admin-csv-link" href="/admin/stores/export" download title="Tất cả cửa hàng, không theo bộ lọc">Xuất CSV <span aria-hidden="true">↓</span></a>
        </div>
        {storeRows.length ? <>
          <div className="stores-row stores-row-head" aria-hidden="true"><span>Cửa hàng</span><span>Liên hệ</span><span>Đánh giá</span><span>Ngày tạo</span><span>Trạng thái</span><span /></div>
          <ul className="stores-rows">
            {storeRows.map((store) => (
              <li className="stores-row" key={store.id}>
                <div className="stores-identity">
                  {store.logo_url
                    ? <span className="stores-avatar has-logo" aria-hidden="true"><Image src={store.logo_url} width={42} height={42} alt="" unoptimized /></span>
                    : <span className={`stores-avatar status-tone-${store.status}`} aria-hidden="true">{store.name.trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"}</span>}
                  <div><Link href={`/admin/stores/${store.id}`}>{store.name}</Link><small>/{store.slug}</small></div>
                </div>
                <div className="stores-contact">
                  {store.phone ? <span>{store.phone}</span> : <span className="stores-muted">Chưa có số điện thoại</span>}
                  {store.address && <small title={store.address}>{store.address}</small>}
                </div>
                <StoreRating rating={ratings.get(store.id)} failed={Boolean(ratingsResult.error)} />
                <div className="stores-date"><span className="stores-mobile-label">Tạo ngày </span>{new Date(store.created_at).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</div>
                <div><span className={`stores-status status-tone-${store.status}`}>{statusLabels[store.status] ?? store.status}</span></div>
                <StoreActions storeId={store.id} storeName={store.name} status={store.status} search={search} filterStatus={filterStatus} canManage={canManage} canDelete={canDelete} />
              </li>
            ))}
          </ul>
        </> : <div className="stores-empty">
          <span aria-hidden="true">▦</span>
          <b>{filtered ? "Không tìm thấy cửa hàng phù hợp" : "Chưa có cửa hàng nào"}</b>
          <p>{filtered ? "Thử từ khóa khác hoặc xóa bộ lọc." : "Cửa hàng mới sẽ xuất hiện tại đây sau khi chủ quán đăng ký."}</p>
          {filtered && <Link href="/admin/stores">Xóa bộ lọc</Link>}
        </div>}
      </section>
    </div>
  );
}

type StoreRatingSummary = { store_id: string; review_count: number; average_rating: number | string | null };

function StoreRating({ rating, failed }: { rating?: StoreRatingSummary; failed: boolean }) {
  if (failed) return <div className="stores-rating stores-muted">—</div>;
  if (!rating || !rating.review_count) return <div className="stores-rating stores-muted">Chưa có đánh giá</div>;
  const average = Number(rating.average_rating ?? 0);
  const label = average.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <div className="stores-rating" title={`Trung bình ${label} sao từ ${rating.review_count} đánh giá`}>
      <span className="stores-rating-score"><span className="stores-rating-star" aria-hidden="true">★</span>{label}</span>
      <small>{Number(rating.review_count).toLocaleString("vi-VN")} đánh giá</small>
    </div>
  );
}
