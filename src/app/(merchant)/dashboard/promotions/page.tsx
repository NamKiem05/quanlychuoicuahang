import Loyalty from './loyalty';
import Link from "next/link";
import { requireFeature } from "@/lib/mvp-features";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { updatePromotionActive, updatePromotionPublic } from "../actions";
import { dashboardMessages, formatPrice, requireDashboardPage } from "../data";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import TabsNav from "@/components/ui/tabs-nav";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { requireMerchantFeature } from "@/lib/merchant-billing";
import CreatePromotionDialog from "./create-promotion-dialog";
import "./promotions.css";

export const metadata: Metadata = { title: "Mã giảm giá | Quản lý cửa hàng" };

type StatusGroup = "active" | "soon" | "ended";
const groupBadges: Record<StatusGroup, string> = { active: " ui-badge-success", soon: " ui-badge-info", ended: "" };
const promotionTabs = [
  { href: "/dashboard/promotions", label: "Mã giảm giá" },
  { href: "/dashboard/promotions?tab=loyalty", label: "Tích điểm khách quen" },
];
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
    <main className="admin-content ui-page promotions-page">
      <header className="ui-page-head">
        <div>
          <h1>Mã giảm giá</h1>
          <p className="ui-page-meta">Tạo mã cho khách nhập lúc thanh toán{isOwner ? " và thưởng điểm cho khách quen" : ""}.</p>
        </div>
        <div className="ui-page-actions">
          {isOwner && <Link href="/dashboard/promotions/flash-sale" className="ui-btn"><SidebarIcon name="bolt" />Flash Sale GrowDesk</Link>}
          {tab === "codes" && <CreatePromotionDialog today={today} />}
        </div>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {isOwner && <TabsNav label="Loại ưu đãi" tabs={promotionTabs} active={promotionTabs[tab === "loyalty" ? 1 : 0].href} />}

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
  if (error) return <p className="ui-alert ui-alert-danger" role="alert">Không tải được danh sách mã giảm giá. Hãy tải lại trang.</p>;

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
    <section className="ui-stats" aria-label="Tổng quan mã giảm giá">
      <StatCard label="Đang hoạt động" value={count("active")} />
      <StatCard label="Sắp bắt đầu" value={count("soon")} />
      <StatCard label="Đã kết thúc" value={count("ended")} />
      <StatCard label="Tổng lượt dùng" value={totalUses.toLocaleString("vi-VN")} />
    </section>

    <section className="ui-card promo-list" aria-labelledby="promo-list-title">
      <div className="ui-card-head">
        <h2 id="promo-list-title">Mã của cửa hàng</h2>
        {rows.length > 0 && (
          <nav className="ui-segmented" aria-label="Lọc theo trạng thái">
            {statusFilters.map((item) => (
              <Link key={item.key} href={item.key === "all" ? "/dashboard/promotions" : `/dashboard/promotions?status=${item.key}`}
                aria-current={filter === item.key ? "page" : undefined}>
                {item.label}<span className="ui-count">{item.key === "all" ? rows.length : count(item.key)}</span>
              </Link>
            ))}
          </nav>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="ui-empty">
          <b>Chưa có mã giảm giá nào</b>
          <p>Bấm “Tạo mã giảm giá” ở đầu trang để tạo mã đầu tiên và thu hút khách đặt món.</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="ui-empty"><b>Không có mã nào ở trạng thái này</b><Link className="ui-btn ui-btn-sm" href="/dashboard/promotions">Xem tất cả mã</Link></div>
      ) : (
        <div className="ui-table-wrap">
          <table className="ui-table">
            <thead>
              <tr>
                <th scope="col">Mã</th>
                <th scope="col">Mức giảm</th>
                <th scope="col">Thời gian</th>
                <th scope="col">Đã dùng</th>
                <th scope="col">Trạng thái</th>
                <th scope="col"><span className="sr-only">Thao tác</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((promotion) => {
                const minimum = Number(promotion.minimum_subtotal_vnd);
                const used = promotion.usage_limit ? Math.min(100, Math.round((promotion.usage_count / promotion.usage_limit) * 100)) : null;
                const ends = formatDate(promotion.ends_on);
                return (
                  <tr key={promotion.id} data-group={promotion.group}>
                    <td>
                      <b className="promo-code">{promotion.code}</b>
                      <small>{promotion.is_public ? "Hiện trên app" : "Chỉ ai biết mã"}</small>
                    </td>
                    <td data-label="Mức giảm">
                      <b className="promo-amount">{promotion.discount_type === "percent" ? `${promotion.discount_value}%` : formatPrice(Number(promotion.discount_value))}</b>
                      <small>{minimum > 0 ? `Đơn từ ${formatPrice(minimum)}` : "Mọi đơn"}</small>
                    </td>
                    <td data-label="Thời gian" className="promo-dates">
                      Từ {formatDate(promotion.starts_on)}
                      <small>{ends ? `Đến ${ends}` : "Không hết hạn"}</small>
                    </td>
                    <td data-label="Đã dùng">
                      <span className="promo-usage">{promotion.usage_count.toLocaleString("vi-VN")}{promotion.usage_limit ? ` / ${promotion.usage_limit.toLocaleString("vi-VN")} lượt` : " lượt"}</span>
                      {used === null ? <small>Không giới hạn</small> : <span className="ui-bar" aria-hidden="true"><i style={{ width: `${used}%` }} /></span>}
                    </td>
                    <td data-label="Trạng thái"><span className={`ui-badge${groupBadges[promotion.group]}`}>{promotion.label}</span></td>
                    <td className="promo-row-actions">
                      <form action={updatePromotionPublic}>
                        <input type="hidden" name="promotion_id" value={promotion.id} />
                        <input type="hidden" name="next_public" value={String(!promotion.is_public)} />
                        <button className="ui-btn ui-btn-sm" type="submit" aria-label={`${promotion.is_public ? "Ẩn khỏi app" : "Hiện trên app"}: mã ${promotion.code}`}>{promotion.is_public ? "Ẩn khỏi app" : "Hiện trên app"}</button>
                      </form>
                      <form action={updatePromotionActive}>
                        <input type="hidden" name="promotion_id" value={promotion.id} />
                        <input type="hidden" name="next_active" value={String(!promotion.is_active)} />
                        <button className={`ui-btn ui-btn-sm${promotion.is_active ? " ui-btn-danger-quiet" : ""}`} type="submit" aria-label={`${promotion.is_active ? "Tắt" : "Bật lại"} mã ${promotion.code}`}>{promotion.is_active ? "Tắt mã" : "Bật lại"}</button>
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
