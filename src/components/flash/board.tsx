import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { vietnamProvinces } from "@/lib/vietnam-provinces";
import { Slots, Submit } from "./controls";
import "./flash.css";

const states = {
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Từ chối",
  withdrawn: "Đã rút",
};
type Slot = {
  id: string;
  slot: string;
  title: string;
  province: number | null;
  start: string;
  end: string;
  paused: boolean;
  min_discount: number;
  per_customer: number;
  max_products: number;
  auto_approve: boolean;
  items: {
    id: string;
    store: string;
    name: string;
    price: number;
    quota: number;
    sold: number;
    state: keyof typeof states;
  }[];
};
const date = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});
const money = (n: number) => n.toLocaleString("vi-VN") + " ₫";
const errors: Record<string, string> = {
  "invalid slots": "Khung giờ đã kết thúc hoặc trùng nhau.",
  "invalid deal":
    "Kiểm tra giá đăng ký, mức giảm tối thiểu và thời gian chiến dịch.",
  "duplicate deal":
    "Món đã đăng ký hoặc từng phát sinh đơn trong khung giờ này.",
  "product limit": "Đã đủ số món của quán trong chiến dịch.",
};
export default async function FlashBoard({
  shop,
  result,
}: {
  shop?: string;
  result?: string;
}) {
  const db = await createClient();
  const back = shop ? "/dashboard/promotions" : "/admin/content/mobile-home";
  const path = shop ? back + "/flash-sale" : "/admin/content/flash-sale";
  const { data, error } = await db.rpc("flash_list", {
    mode: shop ? "owner" : "admin",
    shop: shop ?? null,
  });
  const slots: Slot[] = data?.slots ?? [];
  const products = shop
    ? await db
        .from("products")
        .select("id,name,price_vnd,sale_price_vnd")
        .eq("store_id", shop)
        .eq("status", "active")
        .eq("variants_enabled", false)
        .order("name")
    : null;
  async function save(action: string, id: string, form: FormData) {
    "use server";
    const client = await createClient();
    const ends = form.getAll("end");
    const payload = {
      ...Object.fromEntries(form),
      id: id || null,
      store: shop ?? null,
      auto: form.has("auto"),
      slots: form
        .getAll("start")
        .map((start, i) => ({
          start: start + "+07:00",
          end: ends[i] + "+07:00",
        })),
    };
    const response = await client.rpc("flash_manage", { action, payload });
    const status = response.error
      ? Object.hasOwn(errors, response.error.message)
        ? response.error.message
        : "failed"
      : "ok";
    redirect(path + "?result=" + encodeURIComponent(status));
  }
  const control = (
    action: string,
    id: string,
    label: string,
    secondary = false,
  ) => (
    <form action={save.bind(null, action, id)}>
      <Submit label={label} secondary={secondary} />
    </form>
  );
  return (
    <main className="admin-content fs-board">
      <Link href={back}>← {shop ? "Mã giảm giá" : "Trang chủ app"}</Link>
      <h1 className="admin-page-title">Flash Sale</h1>
      <p>
        {shop
          ? "Quán chịu phần giảm giá. Mỗi khung giờ có số suất riêng. Chỉ đăng ký món không có biến thể."
          : "Tạo chiến dịch và duyệt món từ các quán tham gia."}{" "}
        Giờ Việt Nam (GMT+7).
      </p>
      {result && (
        <p role="status" className={result === "ok" ? "fs-ok" : "fs-error"}>
          {result === "ok"
            ? "Đã lưu thay đổi."
            : Object.hasOwn(errors, result)
              ? errors[result]
              : "Không lưu được. Kiểm tra dữ liệu và quyền truy cập."}
        </p>
      )}
      {error || products?.error ? (
        <p role="alert">
          Không tải được dữ liệu Flash Sale. Vui lòng thử lại sau.
        </p>
      ) : (
        <>
          {!shop && (
            <details className="fs-card" open={!slots.length}>
              <summary>Tạo chiến dịch</summary>
              <form action={save.bind(null, "create", "")}>
                <div className="fs-grid">
                  <label>
                    Tên chiến dịch
                    <input required name="title" maxLength={100} />
                  </label>
                  <label>
                    Ảnh banner (tuỳ chọn)
                    <input
                      type="url"
                      pattern="https://.+"
                      name="banner"
                      placeholder="https://…"
                    />
                  </label>
                  <label>
                    Khu vực quán
                    <select name="province">
                      <option value="">Toàn quốc</option>
                      {vietnamProvinces.map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Giảm tối thiểu (%)
                    <input
                      name="discount"
                      required
                      type="number"
                      min="1"
                      max="99"
                      defaultValue="20"
                    />
                  </label>
                  <label>
                    Số món tối đa mỗi quán
                    <input
                      name="max"
                      required
                      type="number"
                      min="1"
                      max="100"
                      defaultValue="3"
                    />
                  </label>
                  <label>
                    Suất mỗi khách / món / khung
                    <input
                      name="limit"
                      required
                      type="number"
                      min="1"
                      max="20"
                      defaultValue="2"
                    />
                  </label>
                </div>
                <Slots />
                <div className="fs-line">
                  <label className="fs-auto">
                    <input type="checkbox" name="auto" /> Tự động duyệt món đủ
                    điều kiện
                  </label>
                  <Submit label="Tạo chiến dịch" />
                </div>
              </form>
            </details>
          )}
          <h2>Khung giờ ({slots.length})</h2>
          {!slots.length && <p>Chưa có khung giờ nào.</p>}
          {slots.map((s) => {
            const ended = Date.parse(s.end) <= Date.parse(data.now);
            const active = !ended && !s.paused;
            const sold = s.items.reduce((n, i) => n + i.sold, 0);
            return (
              <section className="fs-card" key={s.slot}>
                <div className="fs-line">
                  <div>
                    <strong>{s.title}</strong>
                    <p>
                      {date.format(new Date(s.start))} –{" "}
                      {date.format(new Date(s.end))}
                    </p>
                  </div>
                  <b>
                    {ended
                      ? "Đã kết thúc"
                      : s.paused
                        ? "Tạm dừng"
                        : Date.parse(s.start) > Date.parse(data.now)
                          ? "Sắp diễn ra"
                          : "Đang diễn ra"}
                  </b>
                  {!shop &&
                    !ended &&
                    control(
                      s.paused ? "resume" : "pause",
                      s.id,
                      s.paused ? "Tiếp tục chiến dịch" : "Tạm dừng chiến dịch",
                      true,
                    )}
                </div>
                <p>
                  {vietnamProvinces.find((p) => p.code === s.province)?.name ??
                    "Toàn quốc"}{" "}
                  · Giảm từ {s.min_discount}% · Tối đa {s.max_products} món/quán
                  · {s.per_customer} suất/khách/món ·{" "}
                  {s.auto_approve ? "Tự duyệt" : "Admin duyệt"}
                </p>
                <p>
                  Đã đặt {sold} suất · Giá trị món chưa gồm tuỳ chọn{" "}
                  {money(s.items.reduce((n, i) => n + i.sold * i.price, 0))}
                </p>
                {s.items.map((i) => (
                  <div key={i.id} className="fs-line fs-item">
                    <div>
                      <strong>{i.name}</strong>
                      <p>
                        {i.store} · {money(i.price)} · Đã đặt {i.sold}/{i.quota}
                      </p>
                    </div>
                    <span>{states[i.state]}</span>
                    {!shop && !ended && i.state === "pending" && (
                      <>
                        {control("approved", i.id, "Duyệt")}
                        {control("rejected", i.id, "Từ chối", true)}
                      </>
                    )}
                    {shop &&
                      !ended &&
                      ["approved", "pending"].includes(i.state) &&
                      control("withdraw", i.id, "Rút món", true)}
                  </div>
                ))}
                {shop && active && (
                  <form
                    className="fs-line fs-item"
                    action={save.bind(null, "register", s.slot)}
                  >
                    <label>
                      Món và giá hiện tại
                      <select required name="product">
                        <option value="">Chọn món</option>
                        {products?.data?.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {money(p.sale_price_vnd ?? p.price_vnd)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Giá Flash Sale (₫)
                      <input name="price" required type="number" min="1" />
                    </label>
                    <label>
                      Số suất
                      <input
                        name="quota"
                        required
                        type="number"
                        min="1"
                        max="100000"
                      />
                    </label>
                    <Submit label="Đăng ký món" />
                  </form>
                )}
              </section>
            );
          })}
        </>
      )}
    </main>
  );
}
