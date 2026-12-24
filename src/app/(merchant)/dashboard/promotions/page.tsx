import Loyalty from './loyalty';
import Link from "next/link";
import { requireFeature } from "@/lib/mvp-features";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { updatePromotionActive, updatePromotionPublic } from "../actions";
import { dashboardMessages, formatPrice, requireDashboardPage } from "../data";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { requireMerchantFeature } from "@/lib/merchant-billing";
import CreatePromotionDialog from "./create-promotion-dialog";
import "./promotions.css";

export const metadata: Metadata = { title: "Mã giảm giá | Quản lý cửa hàng" };

type StatusGroup = "active" | "soon" | "ended";
const statusFilters: { key: "all" | StatusGroup; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "active", label: "Đang hoạt động" },
  { key: "soon", label: "Sắp bắt đầu" },
  { key: "ended", label: "Đã kết thúc" },
];

function vietnamToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function formatDate(value: string | null) {
  return value ? value.split("-").reverse().join("/") : null;
}

export default async function MerchantPromotionsPage({ searchParams }: { searchParams: Promise<{ message?: string; loyalty?: string; tab?: string; status?: string }> }) {
  requireFeature("promotions");
  const [{ supabase, store, membership }, query] = await Promise.all([requireDashboardPage("/dashboard/promotions"), searchParams]);
  if (!store) redirect("/dashboard");
  await requireMerchantFeature(supabase, store.id, "promotions");

  const isOwner = membership?.role === "owner";
  // The loyalty form redirects back with ?loyalty=…, so its answer opens that tab.
  const tab = isOwner && (query.tab === "loyalty" || query.loyalty) ? "loyalty" : "codes";
  const message = query.message ? dashboardMessages[query.message] : undefined;
  const today = vietnamToday();

  return (
    <main className="admin-content promotions-page">
      <header className="promo-header">
        <div>
          <div className="dashboard-kicker">ƯU ĐÃI CHO KHÁCH HÀNG</div>
          <h1 className="admin-page-title">Mã giảm giá</h1>
          <p>Tạo mã cho khách nhập lúc thanh toán{isOwner ? " và thưởng điểm cho khách quen" : ""}.</p>
        </div>
        <div className="promo-header-actions">
          {isOwner && (
            <Link href="/dashboard/promotions/flash-sale" className="promo-flash">
              <span className="promo-flash-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" /></svg>
              </span>
              <span className="promo-flash-text"><b>Flash Sale GrowDesk</b><small>Đăng ký món giá sốc trên app</small></span>
            </Link>
          )}
          {tab === "codes" && <CreatePromotionDialog today={today} />}
        </div>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {isOwner && (
        <nav className="promo-tabs" aria-label="Loại ưu đãi">
          <Link href="/dashboard/promotions" aria-current={tab === "codes" ? "page" : undefined}>Mã giảm giá</Link>
          <Link href="/dashboard/promotions?tab=loyalty" aria-current={tab === "loyalty" ? "page" : undefined}>Tích điểm khách quen</Link>
        </nav>
      )}

      {tab === "loyalty"
        ? <Loyalty shop={store.id} result={query.loyalty} />
        : <PromotionCodes supabase={supabase} storeId={store.id} today={today} status={query.status} />}
    </main>
  );
}

async function PromotionCodes({ supabase, storeId, today, status }: { supabase: Awaited<ReturnType<typeof requireDashboardPage>>["supabase"]; storeId: string; today: string; status?: string }) {
  const { data: promotions, error } = await supabase
    .from("store_promotions")
    .select("id, code, discount_type, discount_value, minimum_subtotal_vnd, starts_on, ends_on, usage_limit, usage_count, is_active, is_public, created_at")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false });
  if (error) return <p className="promo-load-error" role="alert">Không tải được danh sách mã giảm giá. Hãy tải lại trang.</p>;

  const rows = (promotions ?? []).map((promotion) => {
    const exhausted = promotion.usage_limit !== null && promotion.usage_count >= promotion.usage_limit;
    const expired = promotion.ends_on !== null && promotion.ends_on < today;
    const scheduled = promotion.starts_on > today;
    const [label, group]: [string, StatusGroup] = !promotion.is_active
      ? ["Đã tắt", "ended"]
      : exhausted ? ["Hết lượt", "ended"]
        : expired ? ["Hết hạn", "ended"]
          : scheduled ? ["Sắp bắt đầu", "soon"]
            : ["Đang hoạt động", "active"];
    return { ...promotion, label, group };
  });
  const count = (group: StatusGroup) => rows.filter((row) => row.group === group).length;
  const totalUses = rows.reduce((sum, row) => sum + row.usage_count, 0);
  const filter = statusFilters.some((item) => item.key === status) ? status as "all" | StatusGroup : "all";
  const shown = filter === "all" ? rows : rows.filter((row) => row.group === filter);

  return <>
    <dl className="promo-stats">
      <div><dt>Đang hoạt động</dt><dd>{count("active")}</dd></div>
      <div><dt>Sắp bắt đầu</dt><dd>{count("soon")}</dd></div>
      <div><dt>Đã kết thúc</dt><dd>{count("ended")}</dd></div>
      <div><dt>Tổng lượt dùng</dt><dd>{totalUses.toLocaleString("vi-VN")}</dd></div>
    </dl>

    <section className="promo-panel" aria-labelledby="promo-list-title">
      <div className="promo-panel-head">
        <h2 id="promo-list-title">Mã của cửa hàng</h2>
        {rows.length > 0 && (
          <nav className="promo-filter" aria-label="Lọc theo trạng thái">
            {statusFilters.map((item) => (
              <Link key={item.key} href={item.key === "all" ? "/dashboard/promotions" : `/dashboard/promotions?status=${item.key}`}
                aria-current={filter === item.key ? "page" : undefined}>
                {item.label}<span>{item.key === "all" ? rows.length : count(item.key)}</span>
              </Link>
            ))}
          </nav>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="promo-empty">
          <b>Chưa có mã giảm giá nào</b>
          <p>Tạo mã đầu tiên bằng nút “Tạo mã giảm giá” ở đầu trang để thu hút khách đặt món.</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="promo-empty"><b>Không có mã nào ở trạng thái này</b><p><Link href="/dashboard/promotions">Xem tất cả mã</Link></p></div>
      ) : (
        <div className="promo-table-wrap">
          <table className="promo-table">
            <thead>
              <tr>
                <th scope="col">Mã</th>
                <th scope="col">Mức giảm</th>
                <th scope="col">Đơn tối thiểu</th>
                <th scope="col">Thời gian</th>
                <th scope="col">Đã dùng</th>
                <th scope="col">Trạng thái</th>
                <th scope="col"><span className="promo-sr">Thao tác</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((promotion) => {
                const minimum = Number(promotion.minimum_subtotal_vnd);
                const used = promotion.usage_limit ? Math.min(100, Math.round((promotion.usage_count / promotion.usage_limit) * 100)) : null;
                const ends = formatDate(promotion.ends_on);
                return (
                  <tr key={promotion.id} data-group={promotion.group}>
                    <th scope="row" data-label="Mã">
                      <b className="promo-code">{promotion.code}</b>
                      <small className="promo-visibility" data-public={promotion.is_public}>{promotion.is_public ? "Hiện trên app" : "Chỉ ai biết mã"}</small>
                    </th>
                    <td data-label="Mức giảm" className="promo-amount">
                      {promotion.discount_type === "percent" ? `${promotion.discount_value}%` : formatPrice(Number(promotion.discount_value))}
                    </td>
                    <td data-label="Đơn tối thiểu">{minimum > 0 ? formatPrice(minimum) : "Mọi đơn"}</td>
                    <td data-label="Thời gian">
                      {formatDate(promotion.starts_on)} – {ends ?? "Không hết hạn"}
                    </td>
                    <td data-label="Đã dùng">
                      <span className="promo-usage">{promotion.usage_count.toLocaleString("vi-VN")}<small> / {promotion.usage_limit?.toLocaleString("vi-VN") ?? "không giới hạn"}</small></span>
                      {used !== null && <span className="promo-bar" aria-hidden="true"><i style={{ width: `${used}%` }} /></span>}
                    </td>
                    <td data-label="Trạng thái"><span className="promo-status" data-group={promotion.group}>{promotion.label}</span></td>
                    <td className="promo-row-actions">
                      <form action={updatePromotionPublic}>
                        <input type="hidden" name="promotion_id" value={promotion.id} />
                        <input type="hidden" name="next_public" value={String(!promotion.is_public)} />
                        <button className="promo-button" type="submit" aria-label={`${promotion.is_public ? "Ẩn khỏi app" : "Hiện trên app"}: mã ${promotion.code}`}>{promotion.is_public ? "Ẩn khỏi app" : "Hiện trên app"}</button>
                      </form>
                      <form action={updatePromotionActive}>
                        <input type="hidden" name="promotion_id" value={promotion.id} />
                        <input type="hidden" name="next_active" value={String(!promotion.is_active)} />
                        <button className="promo-button" data-variant={promotion.is_active ? "danger" : "primary"} type="submit" aria-label={`${promotion.is_active ? "Tắt" : "Bật lại"} mã ${promotion.code}`}>{promotion.is_active ? "Tắt mã" : "Bật lại"}</button>
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  </>;
}
