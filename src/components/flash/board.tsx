import { randomUUID } from "node:crypto";
import Link from "next/link";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";
import { redirect } from "next/navigation";
import { bannerImageProblem, imageInfo } from "@/lib/image-info";
import { ImageField } from "@/components/ui/image-field";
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
/** Badge colour of a slot (live, soon …) or of a registered dish. */
const tones: Record<string, string> = {
  live: " ui-badge-success",
  approved: " ui-badge-success",
  soon: " ui-badge-info",
  paused: " ui-badge-warning",
  pending: " ui-badge-warning",
  rejected: " ui-badge-danger",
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
    // A chosen file wins over a pasted link. Checked by content (PNG, JPG or WebP, at most
    // 3 MB, wide enough), then stored in platform-assets like the app homepage banners.
    const file = form.get("banner_file");
    form.delete("banner_file");
    if (action === "create" && file instanceof File && file.size > 0) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = imageInfo(bytes);
      const problem = bannerImageProblem(info, bytes.length);
      if (problem || !info)
        redirect(
          path +
            "?result=" +
            encodeURIComponent("image:" + (problem ?? "Ảnh không hợp lệ.")),
        );
      const upload = await client.storage
        .from("platform-assets")
        .upload(`homepage/flash-${randomUUID()}.${info.ext}`, bytes, {
          contentType: info.type,
          upsert: false,
          cacheControl: "31536000",
        });
      if (upload.error)
        redirect(
          path +
            "?result=" +
            encodeURIComponent("image:Không tải được ảnh lên. Hãy thử lại."),
        );
      form.set(
        "banner",
        client.storage.from("platform-assets").getPublicUrl(upload.data.path)
          .data.publicUrl,
      );
    }
    const payload = {
      ...Object.fromEntries(form),
      id: id || null,
      store: shop ?? null,
      auto: form.has("auto"),
      slots: form.getAll("start").map((start, i) => ({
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
  const now = data?.now ? Date.parse(data.now) : 0;
  const phase = (s: Slot) =>
    Date.parse(s.end) <= now
      ? ({ key: "ended", label: "Đã kết thúc" } as const)
      : s.paused
        ? ({ key: "paused", label: "Tạm dừng" } as const)
        : Date.parse(s.start) > now
          ? ({ key: "soon", label: "Sắp diễn ra" } as const)
          : ({ key: "live", label: "Đang diễn ra" } as const);
  const live = slots.filter((s) => phase(s).key === "live").length;
  const soon = slots.filter((s) => phase(s).key === "soon").length;
  const pending = slots.reduce(
    (n, s) => n + s.items.filter((i) => i.state === "pending").length,
    0,
  );
  const booked = slots.reduce(
    (n, s) => n + s.items.reduce((m, i) => m + i.sold, 0),
    0,
  );
  return (
    <main className="admin-content ui-page fs-board">
      <Link className="ui-btn ui-btn-ghost ui-btn-sm fs-back" href={back}>
        <SidebarIcon name="arrowLeft" />
        {shop ? "Mã giảm giá" : "Trang chủ app"}
      </Link>
      <header className="ui-page-head">
        <div>
          <h1>Flash Sale</h1>
          <p className="ui-page-meta">
            {shop
              ? "Quán chịu phần giảm giá. Mỗi khung giờ có số suất riêng. Chỉ đăng ký được món không có biến thể."
              : "Tạo chiến dịch theo khung giờ và duyệt món các quán đăng ký."}{" "}
            Giờ Việt Nam (GMT+7).
          </p>
        </div>
      </header>
      {result && (
        <Toast
          message={
            result === "ok"
              ? "Đã lưu thay đổi."
              : result.startsWith("image:")
                ? result.slice(6)
                : Object.hasOwn(errors, result)
                  ? errors[result]
                  : "Không lưu được. Kiểm tra dữ liệu và quyền truy cập."
          }
          variant={result === "ok" ? "success" : "error"}
        />
      )}
      {error || products?.error ? (
        <p role="alert" className="ui-alert ui-alert-danger">
          Không tải được dữ liệu Flash Sale. Vui lòng thử lại sau.
        </p>
      ) : (
        <>
          <section className="ui-stats" aria-label="Tổng quan Flash Sale">
            <StatCard label="Đang diễn ra" value={live} />
            <StatCard label="Sắp diễn ra" value={soon} />
            <StatCard
              label={shop ? "Món chờ duyệt" : "Món cần duyệt"}
              value={pending}
            />
            <StatCard label="Suất đã đặt" value={booked} />
          </section>
          {!shop && (
            <details className="ui-card fs-create" open={!slots.length}>
              <summary>
                <span>
                  <strong>Tạo chiến dịch mới</strong>
                  <small>
                    Đặt điều kiện cho món tham gia và các khung giờ bán
                  </small>
                </span>
              </summary>
              <form action={save.bind(null, "create", "")}>
                <fieldset>
                  <legend>Thông tin chiến dịch</legend>
                  <div className="fs-fields">
                    <label className="ui-field fs-wide">
                      Tên chiến dịch
                      <input
                        className="ui-input"
                        required
                        name="title"
                        maxLength={100}
                        placeholder="Ví dụ: Flash Sale trưa nay"
                      />
                    </label>
                    <label className="ui-field">
                      Khu vực quán
                      <select className="ui-select" name="province">
                        <option value="">Toàn quốc</option>
                        {vietnamProvinces.map((p) => (
                          <option key={p.code} value={p.code}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="fs-full fs-banner-field">
                      <ImageField
                        label="Ảnh banner"
                        fileName="banner_file"
                        urlName="banner"
                        urlLabel="Hoặc dán link ảnh có sẵn"
                        ratio="3 / 1"
                        hint="Không bắt buộc · PNG, JPG hoặc WebP, tối đa 3 MB, ảnh ngang rộng từ 800 px (nên dùng tỉ lệ 3:1)"
                      />
                    </div>
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Điều kiện tham gia</legend>
                  <div className="fs-fields fs-three">
                    <label className="ui-field">
                      Giảm tối thiểu
                      <span className="ui-group">
                        <input
                          name="discount"
                          required
                          type="number"
                          min="1"
                          max="99"
                          defaultValue="20"
                        />
                        <span>%</span>
                      </span>
                      <small className="ui-hint">So với giá gốc của món</small>
                    </label>
                    <label className="ui-field">
                      Số món mỗi quán
                      <span className="ui-group">
                        <input
                          name="max"
                          required
                          type="number"
                          min="1"
                          max="100"
                          defaultValue="3"
                        />
                        <span>món</span>
                      </span>
                      <small className="ui-hint">Tối đa trong cả chiến dịch</small>
                    </label>
                    <label className="ui-field">
                      Giới hạn mỗi khách
                      <span className="ui-group">
                        <input
                          name="limit"
                          required
                          type="number"
                          min="1"
                          max="20"
                          defaultValue="2"
                        />
                        <span>suất</span>
                      </span>
                      <small className="ui-hint">Cho mỗi món, mỗi khung giờ</small>
                    </label>
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Khung giờ</legend>
                  <Slots />
                </fieldset>
                <div className="ui-form-actions fs-form-foot">
                  <label className="ui-switch">
                    <input type="checkbox" name="auto" />
                    <i aria-hidden="true" />
                    <span>Tự động duyệt món đủ điều kiện</span>
                  </label>
                  <Submit label="Tạo chiến dịch" />
                </div>
              </form>
            </details>
          )}
          <div className="fs-section-head">
            <h2>Khung giờ</h2>
            <span className="ui-count">{slots.length}</span>
          </div>
          {!slots.length && (
            <div className="ui-card ui-empty">
              <b>Chưa có khung giờ nào</b>
              <p>
                {shop
                  ? "Khi GrowDesk mở chiến dịch Flash Sale, khung giờ sẽ hiện ở đây để quán đăng ký món."
                  : "Tạo chiến dịch ở trên để mở khung giờ cho các quán đăng ký."}
              </p>
            </div>
          )}
          {slots.map((s) => {
            const state = phase(s);
            const ended = state.key === "ended";
            const active = !ended && !s.paused;
            const sold = s.items.reduce((n, i) => n + i.sold, 0);
            const quota = s.items
              .filter((i) => i.state === "approved")
              .reduce((n, i) => n + i.quota, 0);
            return (
              <section
                className="ui-card fs-slot"
                key={s.slot}
              >
                <div className="fs-slot-head">
                  <div>
                    <div className="fs-slot-title">
                      <strong>{s.title}</strong>
                      <span className={"ui-badge" + (tones[state.key] ?? "")}>
                        {state.label}
                      </span>
                    </div>
                    <p className="fs-time">
                      {date.format(new Date(s.start))} –{" "}
                      {date.format(new Date(s.end))}
                    </p>
                  </div>
                  {!shop &&
                    !ended &&
                    control(
                      s.paused ? "resume" : "pause",
                      s.id,
                      s.paused ? "Tiếp tục chiến dịch" : "Tạm dừng chiến dịch",
                      true,
                    )}
                </div>
                <ul className="fs-chips">
                  <li className="ui-badge">
                    {vietnamProvinces.find((p) => p.code === s.province)
                      ?.name ?? "Toàn quốc"}
                  </li>
                  <li className="ui-badge">Giảm từ {s.min_discount}%</li>
                  <li className="ui-badge">Tối đa {s.max_products} món/quán</li>
                  <li className="ui-badge">{s.per_customer} suất/khách/món</li>
                  <li className="ui-badge">{s.auto_approve ? "Tự duyệt" : "Admin duyệt"}</li>
                </ul>
                <div className="fs-progress">
                  <div>
                    <span>
                      Đã đặt <b>{sold}</b>
                      {quota ? " / " + quota : ""} suất
                    </span>
                    <span>
                      {money(s.items.reduce((n, i) => n + i.sold * i.price, 0))}{" "}
                      <small>chưa gồm tuỳ chọn</small>
                    </span>
                  </div>
                  <span className="ui-bar" aria-hidden="true">
                    <i
                      style={{
                        width:
                          (quota ? Math.min(100, (sold / quota) * 100) : 0) +
                          "%",
                      }}
                    />
                  </span>
                </div>
                {s.items.length > 0 && (
                  <ul className="fs-items">
                    {s.items.map((i) => (
                      <li key={i.id}>
                        <div>
                          <strong>{i.name}</strong>
                          <p>
                            {!shop && <>{i.store} · </>}
                            <b className="fs-price">{money(i.price)}</b> · Đã
                            đặt {i.sold}/{i.quota}
                          </p>
                        </div>
                        <span className={"ui-badge" + (tones[i.state] ?? "")}>
                          {states[i.state]}
                        </span>
                        <div className="fs-actions">
                          {!shop && !ended && i.state === "pending" && (
                            <>
                              {control("approved", i.id, "Duyệt")}
                              {control("rejected", i.id, "Từ chối", true)}
                            </>
                          )}
                          {shop &&
                            !ended &&
                            ["approved", "pending"].includes(i.state) &&
                            (
                              <form action={save.bind(null, "withdraw", i.id)}>
                                <ConfirmSubmit
                                  className="ui-btn ui-btn-sm ui-btn-danger-quiet"
                                  message={`Rút món “${i.name}” khỏi khung giờ này? Món sẽ không còn bán với giá Flash Sale.`}
                                  confirmLabel="Rút món"
                                  danger
                                >
                                  Rút món
                                </ConfirmSubmit>
                              </form>
                            )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {shop && active && (
                  <form
                    className="fs-register"
                    action={save.bind(null, "register", s.slot)}
                  >
                    <strong>Đăng ký món</strong>
                    <div className="fs-fields fs-register-fields">
                      <label className="ui-field fs-wide">
                        Món và giá hiện tại
                        <select className="ui-select" required name="product">
                          <option value="">Chọn món</option>
                          {products?.data?.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ·{" "}
                              {money(p.sale_price_vnd ?? p.price_vnd)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="ui-field">
                        Giá Flash Sale
                        <span className="ui-group">
                          <input name="price" required type="number" min="1" />
                          <span>₫</span>
                        </span>
                      </label>
                      <label className="ui-field">
                        Số suất
                        <span className="ui-group">
                          <input
                            name="quota"
                            required
                            type="number"
                            min="1"
                            max="100000"
                          />
                          <span>suất</span>
                        </span>
                      </label>
                      <Submit label="Đăng ký món" />
                    </div>
                    <small className="ui-hint">
                      Giá Flash phải thấp hơn giá gốc ít nhất {s.min_discount}%.
                    </small>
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
