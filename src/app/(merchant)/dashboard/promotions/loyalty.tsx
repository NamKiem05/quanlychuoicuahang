import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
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
      <p className="promo-load-error" role="alert">Không tải được cài đặt tích điểm.</p>
    );
  if (data.issued == null)
    return (
      <p className="promo-load-error" role="status">
        Cấu hình tích điểm riêng cho quán đang chờ cập nhật cơ sở dữ liệu.
      </p>
    );
  const rewards: Reward[] = data.rewards;
  const activeRewards = rewards.filter((r) => r.active).length;
  return (
    <div className="shop-loyalty" id="loyalty">
      {result && (
        <Toast
          message={
            result === "ok"
              ? "Đã lưu thay đổi."
              : result === "duplicate"
                ? "Mức thưởng đã có trong danh sách."
                : "Không lưu được thay đổi. Kiểm tra quyền và thông tin của quán."
          }
          variant={result === "ok" ? "success" : "error"}
        />
      )}
      <dl className="promo-stats">
        <div>
          <dt>Trạng thái</dt>
          <dd>
            <span className="promo-status" data-group={data.enabled ? "active" : "ended"}>
              {data.enabled ? "Đang bật" : "Chưa bật"}
            </span>
          </dd>
        </div>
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
            {Number(data.used).toLocaleString("vi-VN")}
            <small> / {Number(data.issued).toLocaleString("vi-VN")}</small>
          </dd>
        </div>
      </dl>

      <div className="loyalty-grid">
        <section className="promo-panel" aria-labelledby="loyalty-rules-title">
          <div className="promo-panel-head">
            <div>
              <h2 id="loyalty-rules-title">Quy tắc tích điểm</h2>
              <p>
                Khách đã đăng nhập được cộng điểm khi đơn hoàn tất và đã thanh
                toán. Điểm chỉ dùng tại quán này, không đổi thành tiền mặt.
              </p>
            </div>
          </div>
          <form action={save.bind(null, shop, "rules")} className="promo-form loyalty-rules">
            <div className="promo-fields">
              <label className="promo-field">
                Tiền món cho 1 điểm
                <span className="promo-affix">
                  <input
                    type="number"
                    inputMode="numeric"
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
                    inputMode="numeric"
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
            <p className="promo-form-note">
              Tính trên tiền món sau giảm, không gồm phí giao hàng. Ví dụ 10.000 ₫
              cho 1 điểm thì đơn 85.000 ₫ được 8 điểm. Quy tắc mới chỉ áp dụng cho
              điểm cấp từ lần lưu này.
            </p>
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
              <button className="promo-primary" type="submit">
                Lưu quy tắc
              </button>
            </div>
          </form>
        </section>

        <section className="promo-panel" aria-labelledby="loyalty-rewards-title">
          <div className="promo-panel-head">
            <div>
              <h2 id="loyalty-rewards-title">Phần thưởng đổi điểm</h2>
              <p>
                {activeRewards
                  ? activeRewards + " mức đang bật. "
                  : "Chưa có mức nào đang bật. "}
                Quán tự chi trả voucher khách đổi.
              </p>
            </div>
          </div>
          {rewards.length ? (
            <ul className="loyalty-rewards">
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
                    data-group={r.active ? "active" : "ended"}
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
                  inputMode="numeric"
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
                  inputMode="numeric"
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
          <p className="promo-form-note">
            Tắt một mức chỉ dừng lượt đổi mới. Voucher khách đã đổi vẫn dùng được
            tại quán.
          </p>
        </section>
      </div>
    </div>
  );
}
