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
  return (
    <section className="dashboard-card shop-loyalty" id="loyalty">
      <h2>Tích điểm · {data.enabled ? "Đang bật" : "Chưa bật"}</h2>
      <p>
        Quán tự chi trả ưu đãi. Điểm chỉ dùng tại quán này, không chuyển nhượng
        hoặc đổi thành tiền mặt.
      </p>
      {result && (
        <p role="status">
          {result === "ok"
            ? "Đã lưu thay đổi."
            : result === "duplicate"
              ? "Mức thưởng đã có trong danh sách."
              : "Không lưu được thay đổi. Kiểm tra quyền và thông tin của quán."}
        </p>
      )}
      <p>
        Đã cấp {data.earned} điểm · Đã đổi {data.spent} điểm · Đã dùng{" "}
        {data.used}/{data.issued} voucher
      </p>
      <form action={save.bind(null, shop, "rules")}>
        <label>
          Tiền món cho 1 điểm (₫)
          <input
            type="number"
            name="unit"
            required
            min="1000"
            max="10000000"
            defaultValue={data.rules.unit_vnd}
          />
        </label>
        <label>
          Hạn sử dụng (ngày)
          <input
            type="number"
            required
            name="days"
            min="1"
            max="3650"
            defaultValue={data.rules.days}
          />
        </label>
        <label>
          <span>
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={data.enabled}
            />{" "}
            Bật tích điểm
          </span>
        </label>
        <button>Lưu quy tắc</button>
      </form>
      <p>
        Tính trên tiền món sau giảm, không gồm phí giao hàng. Quy tắc mới chỉ áp
        dụng cho điểm cấp từ lần lưu này. Tắt tích điểm vẫn cho phép đổi điểm
        còn hạn.
      </p>
      <h3>Phần thưởng của quán</h3>
      {!rewards.some((r) => r.active) && (
        <p>Chưa có phần thưởng đang bật để khách đổi điểm.</p>
      )}
      {rewards.map((r) => (
        <form key={r.id} action={save.bind(null, shop, "toggle")}>
          <input type="hidden" name="id" value={r.id} />
          <input type="hidden" name="active" value={String(!r.active)} />
          <strong>
            {r.cost} điểm · Giảm {formatPrice(r.amount)}
          </strong>
          <span>{r.active ? "Đang bật" : "Đã tắt"}</span>
          <button>{r.active ? "Tắt" : "Bật lại"}</button>
        </form>
      ))}
      <form action={save.bind(null, shop, "add")}>
        <label>
          Điểm cần đổi
          <input name="cost" required type="number" min="1" max="1000000" />
        </label>
        <label>
          Giá trị voucher (₫)
          <input
            name="amount"
            required
            type="number"
            min="1000"
            max="10000000"
          />
        </label>
        <button>Thêm phần thưởng</button>
      </form>
      <p>
        Tắt phần thưởng chỉ dừng lượt đổi mới. Voucher đã cấp vẫn dùng được tại
        quán.
      </p>
    </section>
  );
}
