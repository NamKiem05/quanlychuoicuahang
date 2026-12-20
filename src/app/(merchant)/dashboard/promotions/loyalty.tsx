import { redirect } from "next/navigation";
import { requireMerchantFeature } from "@/lib/merchant-billing";
import { requireDashboardPage, formatPrice } from "../data";
import "./loyalty.css";

type Reward = { id: string; cost: number; amount: number; active: boolean };
async function save(shop: string, action: string, form: FormData) {
  "use server";
  const { supabase, store, membership } = await requireDashboardPage(
    "/dashboard/promotions",
  );
  if (store?.id !== shop || membership?.role !== "owner")
    redirect("/dashboard");
  await requireMerchantFeature(supabase, shop, "promotions");
  const { error } = await supabase.rpc("loyalty_manage", {
    action,
    payload: {
      ...Object.fromEntries(form),
      shop,
      enabled: form.has("enabled"),
    },
  });
  const result = !error
    ? "ok"
    : error.code === "23505"
      ? "duplicate"
      : "failed";
  redirect("/dashboard/promotions?loyalty=" + result + "#loyalty");
}
export default async function Loyalty({
  shop,
  result,
}: {
  shop: string;
  result?: string;
}) {
  const { supabase } = await requireDashboardPage("/dashboard/promotions");
  const { data, error } = await supabase.rpc("loyalty_manage", {
    action: "store",
    payload: { shop },
  });
  if (error)
    return error.code === "PGRST202" ? null : (
      <p role="alert">Không tải được cài đặt tích điểm.</p>
    );
  if (data.issued == null)
    return (
      <p role="status">
        Cấu hình tích điểm riêng cho quán đang chờ cập nhật cơ sở dữ liệu.
      </p>
    );
  const rewards: Reward[] = data.rewards;
  const activeRewards = rewards.filter((r) => r.active).length;
  return (
    <section className="dashboard-card shop-loyalty" id="loyalty">
      <div className="dashboard-card-heading">
        <div>
          <span className="card-number">03</span>
          <h2>Tích điểm cho khách quen</h2>
          <span
            className="promo-status"
            data-tone={data.enabled ? undefined : "off"}
          >
            {data.enabled ? "Đang bật" : "Chưa bật"}
          </span>
        </div>
        <p>
          Khách đã đăng nhập được cộng điểm khi đơn hoàn tất và đã thanh toán,
          rồi đổi điểm lấy voucher. Quán tự chi trả ưu đãi; điểm chỉ dùng tại
          quán này, không chuyển nhượng hay đổi thành tiền mặt.
        </p>
      </div>
      {result && (
        <p
          role="status"
          className={
            result === "ok"
              ? "loyalty-note loyalty-note-ok"
              : "loyalty-note loyalty-note-error"
          }
        >
          {result === "ok"
            ? "Đã lưu thay đổi."
            : result === "duplicate"
              ? "Mức thưởng đã có trong danh sách."
              : "Không lưu được thay đổi. Kiểm tra quyền và thông tin của quán."}
        </p>
      )}
      <dl className="loyalty-stats">
        <div>
          <dt>Điểm đã cấp</dt>
          <dd>{Number(data.earned).toLocaleString("vi-VN")}</dd>
        </div>
        <div>
          <dt>Điểm khách đã đổi</dt>
          <dd>{Number(data.spent).toLocaleString("vi-VN")}</dd>
        </div>
        <div>
          <dt>Voucher đã dùng</dt>
          <dd>
            {data.used}
            <small> / {data.issued}</small>
          </dd>
        </div>
      </dl>

      <form action={save.bind(null, shop, "rules")} className="promo-form">
        <fieldset className="promo-group">
          <legend>
            <b>Quy tắc tích điểm</b>
            <small>
              Tính trên tiền món sau giảm, không gồm phí giao hàng. Quy tắc mới
              chỉ áp dụng cho điểm cấp từ lần lưu này.
            </small>
          </legend>
          <div className="promo-fields">
            <label className="promo-field">
              Tiền món cho 1 điểm
              <span className="promo-affix">
                <input
                  type="number"
                  name="unit"
                  required
                  min="1000"
                  max="10000000"
                  step="1000"
                  defaultValue={data.rules.unit_vnd}
                />
                <i>₫</i>
              </span>
            </label>
            <label className="promo-field">
              Điểm có hạn trong
              <span className="promo-affix">
                <input
                  type="number"
                  required
                  name="days"
                  min="1"
                  max="3650"
                  defaultValue={data.rules.days}
                />
                <i>ngày</i>
              </span>
            </label>
          </div>
        </fieldset>
        <label className="promo-switch">
          <input type="checkbox" name="enabled" defaultChecked={data.enabled} />
          <span className="promo-switch-track" aria-hidden="true" />
          <span className="promo-switch-text">
            <b>Bật tích điểm</b>
            <small>
              Tắt chỉ dừng cộng điểm mới. Khách vẫn đổi được điểm còn hạn.
            </small>
          </span>
        </label>
        <div className="promo-form-foot">
          <p>Ví dụ: 10.000 ₫ cho 1 điểm thì đơn 85.000 ₫ được 8 điểm.</p>
          <button className="promo-primary" type="submit">
            Lưu quy tắc
          </button>
        </div>
      </form>

      <div className="loyalty-rewards">
        <div className="loyalty-rewards-head">
          <b>Phần thưởng đổi điểm</b>
          <small>
            {activeRewards
              ? activeRewards + " mức đang bật"
              : "Chưa có mức nào đang bật"}
          </small>
        </div>
        {rewards.length ? (
          <ul>
            {rewards.map((r) => (
              <li key={r.id} data-off={r.active ? undefined : ""}>
                <span className="loyalty-cost">
                  {r.cost.toLocaleString("vi-VN")} <small>điểm</small>
                </span>
                <span className="loyalty-arrow" aria-hidden="true">
                  →
                </span>
                <strong>Giảm {formatPrice(r.amount)}</strong>
                <span
                  className="promo-status"
                  data-tone={r.active ? undefined : "off"}
                >
                  {r.active ? "Đang bật" : "Đã tắt"}
                </span>
                <form action={save.bind(null, shop, "toggle")}>
                  <input type="hidden" name="id" value={r.id} />
                  <input
                    type="hidden"
                    name="active"
                    value={String(!r.active)}
                  />
                  <button className="promo-button" type="submit">
                    {r.active ? "Tắt" : "Bật lại"}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="loyalty-empty">
            Chưa có phần thưởng. Thêm ít nhất một mức để khách đổi được điểm.
          </p>
        )}
        <form
          action={save.bind(null, shop, "add")}
          className="promo-form loyalty-add"
        >
          <label className="promo-field">
            Điểm cần đổi
            <span className="promo-affix">
              <input
                name="cost"
                required
                type="number"
                min="1"
                max="1000000"
                placeholder="VD: 50"
              />
              <i>điểm</i>
            </span>
          </label>
          <label className="promo-field">
            Giá trị voucher
            <span className="promo-affix">
              <input
                name="amount"
                required
                type="number"
                min="1000"
                max="10000000"
                step="1000"
                placeholder="VD: 10000"
              />
              <i>₫</i>
            </span>
          </label>
          <button className="promo-primary" type="submit">
            Thêm phần thưởng
          </button>
        </form>
        <small>
          Tắt một mức chỉ dừng lượt đổi mới. Voucher khách đã đổi vẫn dùng được
          tại quán.
        </small>
      </div>
    </section>
  );
}
