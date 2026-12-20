import Loyalty from './loyalty';
import Link from "next/link";
import { requireFeature } from "@/lib/mvp-features";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createPromotion, updatePromotionActive, updatePromotionPublic } from "../actions";
import { dashboardMessages, formatPrice, requireDashboardPage } from "../data";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { requireMerchantFeature } from "@/lib/merchant-billing";
import "./promotions.css";

export const metadata: Metadata = { title: "Mã giảm giá | Quản lý cửa hàng" };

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
  return value ? value.split("-").reverse().join("/") : "Không giới hạn";
}

export default async function MerchantPromotionsPage({ searchParams }: { searchParams: Promise<{ message?: string;loyalty?:string }> }) {
  requireFeature("promotions");
  const [{ supabase, store, membership }, query] = await Promise.all([requireDashboardPage("/dashboard/promotions"), searchParams]);
  if (!store) redirect("/dashboard");
  await requireMerchantFeature(supabase, store.id, "promotions");

  const { data: promotions } = await supabase
    .from("store_promotions")
    .select("id, code, discount_type, discount_value, minimum_subtotal_vnd, starts_on, ends_on, usage_limit, usage_count, is_active, is_public, created_at")
    .eq("store_id", store.id)
    .order("created_at", { ascending: false });
  const message = query.message ? dashboardMessages[query.message] : undefined;
  const today = vietnamToday();

  return (
    <main className="admin-content promotions-page">
      <div className="dashboard-kicker">ƯU ĐÃI CHO KHÁCH HÀNG</div>
      <h1 className="admin-page-title">Mã giảm giá</h1>
      {membership?.role === "owner" && (
        <Link className="promo-flash" href="/dashboard/promotions/flash-sale">
          <span className="promo-flash-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" /></svg>
          </span>
          <span className="promo-flash-text">
            <b>Flash Sale của GrowDesk</b>
            <small>Đăng ký món giá sốc vào các khung giờ Flash Sale để hiện nổi bật trên app khách hàng.</small>
          </span>
          <span className="promo-flash-go">Đăng ký món →</span>
        </Link>
      )}
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      <section className="dashboard-card promo-create">
        <div className="dashboard-card-heading">
          <div><span className="card-number">01</span><h2>Tạo mã mới</h2></div>
          <p>Khách nhập mã lúc thanh toán trên web hoặc app để được giảm giá.</p>
        </div>
        <form action={createPromotion} className="promo-form">
          <fieldset className="promo-group">
            <legend><b>Mã và mức giảm</b><small>Mã gồm 3–24 ký tự: chữ, số hoặc dấu gạch ngang.</small></legend>
            <div className="promo-fields">
              <label className="promo-field promo-field-wide">Mã giảm giá
                <input className="promo-code-input" name="code" required minLength={3} maxLength={24} pattern="[A-Za-z0-9][A-Za-z0-9\-]{2,23}" placeholder="VD: ANNGON20" autoComplete="off" />
              </label>
              <div className="promo-field">
                <span id="promo-type-label">Hình thức giảm</span>
                <div className="promo-segment" role="radiogroup" aria-labelledby="promo-type-label">
                  <label><input type="radio" name="discount_type" value="percent" defaultChecked /><span>Theo %</span></label>
                  <label><input type="radio" name="discount_type" value="fixed" /><span>Số tiền (₫)</span></label>
                </div>
              </div>
              <label className="promo-field">Mức giảm
                <input name="discount_value" type="number" min="1" max="1000000000" step="1" required placeholder="VD: 20 (%) hoặc 30000 (₫)" />
              </label>
            </div>
          </fieldset>

          <fieldset className="promo-group">
            <legend><b>Điều kiện</b><small>Để trống giới hạn lượt dùng nếu không muốn giới hạn.</small></legend>
            <div className="promo-fields">
              <label className="promo-field">Đơn tối thiểu
                <span className="promo-affix"><input name="minimum_subtotal_vnd" type="number" min="0" max="1000000000000" step="1000" defaultValue="0" required /><i>₫</i></span>
              </label>
              <label className="promo-field">Giới hạn lượt dùng
                <span className="promo-affix"><input name="usage_limit" type="number" min="1" max="1000000" step="1" placeholder="Không giới hạn" /><i>lượt</i></span>
              </label>
            </div>
          </fieldset>

          <fieldset className="promo-group">
            <legend><b>Thời gian áp dụng</b><small>Ngày bắt đầu để trống nghĩa là từ hôm nay.</small></legend>
            <div className="promo-fields">
              <label className="promo-field">Bắt đầu từ<input name="starts_on" type="date" min={today} /></label>
              <label className="promo-field">Ngày hết hạn<input name="ends_on" type="date" min={today} /></label>
            </div>
          </fieldset>

          <label className="promo-switch">
            <input name="is_public" type="checkbox" />
            <span className="promo-switch-track" aria-hidden="true" />
            <span className="promo-switch-text"><b>Hiện trên app khách hàng</b><small>Khách thấy mã ở mục Ưu đãi trên app. Tắt nếu chỉ muốn gửi mã cho khách quen.</small></span>
          </label>

          <div className="promo-form-foot">
            <p>Giảm theo % tối đa 100% và chỉ tính trên tiền món, không trừ phí giao hàng.</p>
            <button className="promo-primary" type="submit">Tạo mã giảm giá</button>
          </div>
        </form>
      </section>

      <section className="dashboard-card promo-list-card">
        <div className="dashboard-card-heading">
          <div><span className="card-number">02</span><h2>Mã của cửa hàng</h2></div>
          <p>{promotions?.length ?? 0} mã</p>
        </div>
        {promotions?.length ? (
          <div className="promo-tickets">
            {promotions.map((promotion) => {
              const exhausted = promotion.usage_limit !== null && promotion.usage_count >= promotion.usage_limit;
              const scheduled = promotion.starts_on > today;
              const expired = promotion.ends_on !== null && promotion.ends_on < today;
              const [statusLabel, tone] = !promotion.is_active
                ? ["Đã tắt", "off"]
                : exhausted
                  ? ["Hết lượt", "off"]
                  : expired
                    ? ["Hết hạn", "off"]
                    : scheduled
                      ? ["Sắp bắt đầu", "soon"]
                      : ["Đang hoạt động", "on"];
              const percent = promotion.discount_type === "percent";
              const minimum = Number(promotion.minimum_subtotal_vnd);
              const used = promotion.usage_limit ? Math.min(100, Math.round((promotion.usage_count / promotion.usage_limit) * 100)) : null;
              return (
                <article className="promo-ticket" data-tone={tone} key={promotion.id}>
                  <div className="promo-stub">
                    <small>Giảm</small>
                    <strong>{percent ? `${promotion.discount_value}%` : formatPrice(Number(promotion.discount_value))}</strong>
                  </div>
                  <div className="promo-body">
                    <div className="promo-title">
                      <b>{promotion.code}</b>
                      <span className="promo-status" data-tone={tone}>{statusLabel}</span>
                    </div>
                    <dl className="promo-meta">
                      <div><dt>Đơn tối thiểu</dt><dd>{minimum > 0 ? formatPrice(minimum) : "Mọi đơn"}</dd></div>
                      <div><dt>Thời gian</dt><dd>{formatDate(promotion.starts_on)} → {formatDate(promotion.ends_on)}</dd></div>
                      <div className="promo-usage">
                        <dt>Đã dùng</dt>
                        <dd>{promotion.usage_count} / {promotion.usage_limit ?? "∞"} lượt</dd>
                        {used !== null && <span className="promo-bar" aria-hidden="true"><i style={{ width: `${used}%` }} /></span>}
                      </div>
                    </dl>
                    <div className="promo-foot">
                      <span className="promo-visibility" data-public={promotion.is_public}>
                        {promotion.is_public ? "Đang hiện trên app" : "Chỉ ai biết mã mới dùng được"}
                      </span>
                      <div className="promo-actions">
                        <form action={updatePromotionPublic}>
                          <input type="hidden" name="promotion_id" value={promotion.id} />
                          <input type="hidden" name="next_public" value={String(!promotion.is_public)} />
                          <button className="promo-button" type="submit">{promotion.is_public ? "Ẩn khỏi app" : "Hiện trên app"}</button>
                        </form>
                        <form action={updatePromotionActive}>
                          <input type="hidden" name="promotion_id" value={promotion.id} />
                          <input type="hidden" name="next_active" value={String(!promotion.is_active)} />
                          <button className="promo-button" data-variant={promotion.is_active ? "danger" : "primary"} type="submit">{promotion.is_active ? "Tắt mã" : "Bật lại"}</button>
                        </form>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="promo-empty"><b>Chưa có mã giảm giá nào</b><p>Tạo mã đầu tiên ở phía trên để thu hút khách đặt món.</p></div>
        )}
      </section>

      {membership?.role === "owner" && <Loyalty shop={store.id} result={query.loyalty} />}
    </main>
  );
}
