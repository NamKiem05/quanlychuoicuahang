import { redirect } from "next/navigation";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";
import { requireMerchantFeature } from "@/lib/merchant-billing";
import { requireDashboardPage, formatPrice } from "../data";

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
      <p className="ui-alert ui-alert-danger" role="alert">Không tải được cài đặt tích điểm.</p>
    );
  if (data.issued == null)
    return (
      <p className="ui-alert ui-alert-warning" role="status">
        Cấu hình tích điểm riêng cho quán đang chờ cập nhật cơ sở dữ liệu.
      </p>
    );
  const rewards: Reward[] = data.rewards;
  const activeRewards = rewards.filter((r) => r.active).length;
  return (
    <div className="loyalty" id="loyalty">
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
      <section className="ui-stats" aria-label="Tổng quan tích điểm">
        <StatCard label="Tích điểm" value={data.enabled ? "Đang bật" : "Chưa bật"} />
        <StatCard label="Điểm đã cấp" value={Number(data.earned).toLocaleString("vi-VN")} />
        <StatCard label="Điểm khách đã đổi" value={Number(data.spent).toLocaleString("vi-VN")} />
        <StatCard label="Voucher đã dùng" value={Number(data.used).toLocaleString("vi-VN")} note={`trên ${Number(data.issued).toLocaleString("vi-VN")} voucher đã đổi`} />
      </section>

      <div className="loyalty-grid">
        <section className="ui-card" aria-labelledby="loyalty-rules-title">
          <div className="ui-card-head">
            <div>
              <h2 id="loyalty-rules-title">Quy tắc tích điểm</h2>
              <p>
                Khách đã đăng nhập được cộng điểm khi đơn hoàn tất và đã thanh
                toán. Điểm chỉ dùng tại quán này, không đổi thành tiền mặt.
              </p>
            </div>
          </div>
          <form action={save.bind(null, shop, "rules")} className="promo-form">
            <div className="ui-form-grid">
              <label className="ui-field">
                Tiền món cho 1 điểm
                <span className="ui-group">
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
                  <span>₫</span>
                </span>
              </label>
              <label className="ui-field">
                Điểm có hạn trong
                <span className="ui-group">
                  <input
                    type="number"
                    inputMode="numeric"
                    required
                    name="days"
                    min="1"
                    max="3650"
                    defaultValue={data.rules.days}
                  />
                  <span>ngày</span>
                </span>
              </label>
            </div>
            <p className="ui-note">
              Tính trên tiền món sau giảm, không gồm phí giao hàng. Ví dụ 10.000 ₫
              cho 1 điểm thì đơn 85.000 ₫ được 8 điểm. Quy tắc mới chỉ áp dụng cho
              điểm cấp từ lần lưu này.
            </p>
            <label className="ui-switch">
              <input type="checkbox" name="enabled" defaultChecked={data.enabled} />
              <i aria-hidden="true" />
              <span>
                Bật tích điểm
                <small>
                  Tắt chỉ dừng cộng điểm mới. Khách vẫn đổi được điểm còn hạn.
                </small>
              </span>
            </label>
            <div className="ui-form-actions">
              <button className="ui-btn ui-btn-primary" type="submit">
                Lưu quy tắc
              </button>
            </div>
          </form>
        </section>

        <section className="ui-card" aria-labelledby="loyalty-rewards-title">
          <div className="ui-card-head">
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
                    {r.cost.toLocaleString("vi-VN")} điểm
                  </span>
                  <SidebarIcon name="arrowRight" />
                  <strong>Giảm {formatPrice(r.amount)}</strong>
                  <span
                    className={"ui-badge" + (r.active ? " ui-badge-success" : "")}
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
                    <button className="ui-btn ui-btn-sm" type="submit">
                      {r.active ? "Tắt" : "Bật lại"}
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <div className="ui-empty">
              <b>Chưa có phần thưởng</b>
              <p>Thêm ít nhất một mức để khách đổi được điểm.</p>
            </div>
          )}
          <form
            action={save.bind(null, shop, "add")}
            className="loyalty-add"
          >
            <label className="ui-field">
              Điểm cần đổi
              <span className="ui-group">
                <input
                  name="cost"
                  required
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="1000000"
                  placeholder="VD: 50"
                />
                <span>điểm</span>
              </span>
            </label>
            <label className="ui-field">
              Giá trị voucher
              <span className="ui-group">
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
                <span>₫</span>
              </span>
            </label>
            <button className="ui-btn" type="submit">
              Thêm phần thưởng
            </button>
          </form>
          <p className="ui-note">
            Tắt một mức chỉ dừng lượt đổi mới. Voucher khách đã đổi vẫn dùng được
            tại quán.
          </p>
        </section>
      </div>
    </div>
  );
}
