import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { featureEnabled } from "@/lib/mvp-features";
import StatCard from "@/components/ui/stat-card";
import { TimeChart } from "./charts";
import { MonitorFrame, Panel, Pill, rangeLabel, timeAxis, type Tone } from "./monitor-ui";

/*
 * Platform monitoring (platform admins only): stores, orders, store bank transfers and plan
 * payments in the period. Plan payments and theme tables are not readable with the service role
 * (their grants were revoked on purpose), so they are read with the admin's own session, whose RLS
 * policies allow platform admins - as on the other admin pages.
 */

const storeStatuses = [
  { key: "active", label: "Đang hoạt động", color: "var(--mon-series-3)" },
  { key: "draft", label: "Chờ duyệt", color: "var(--mon-warning)" },
  { key: "paused", label: "Tạm dừng", color: "var(--mon-neutral)" },
  { key: "suspended", label: "Đã khóa", color: "var(--mon-critical)" },
];
const mismatchResults = ["unmatched", "account_mismatch", "amount_mismatch"];
const sampleLimit = 10000;
const money = (value: number) => `${value.toLocaleString("vi-VN")}₫`;
const count = (result: { count: number | null; error: unknown }) => (result.error ? null : result.count ?? 0);
const show = (value: number | null) => (value == null ? "—" : value.toLocaleString("vi-VN"));

export default async function PlatformPage({ hours }: { hours: number }) {
  await connection();
  const client = await createClient();
  const db = createAdminClient();
  const now = new Date().getTime();
  const since = new Date(now - hours * 3_600_000).toISOString();
  const head = { count: "exact" as const, head: true };
  const themes = featureEnabled("themeStudio");

  const [storesTotal, ...storeCounts] = await Promise.all([
    db.from("stores").select("id", head),
    ...storeStatuses.map((s) => db.from("stores").select("id", head).eq("status", s.key)),
  ]);
  const [newStores, orders, ordersTotal, transfers, mismatched, paid, pendingPayments, reviewPayments, templates, licenses] = await Promise.all([
    db.from("stores").select("created_at").gte("created_at", since).limit(sampleLimit),
    db.from("orders").select("created_at, status").gte("created_at", since).limit(sampleLimit),
    db.from("orders").select("id", head),
    db.from("bank_transfer_webhook_events").select("id", head).gte("received_at", since),
    db.from("bank_transfer_webhook_events").select("id", head).gte("received_at", since).in("result", mismatchResults),
    client.from("merchant_plan_payments").select("amount_vnd").eq("status", "approved").gt("amount_vnd", 0).gte("paid_at", since).limit(sampleLimit),
    client.from("merchant_plan_payments").select("id", head).eq("status", "pending"),
    client.from("merchant_plan_payments").select("id", head).eq("status", "needs_review"),
    themes ? client.from("storefront_template_catalog").select("id", head).eq("is_enabled", true) : Promise.resolve(null),
    themes ? client.from("storefront_theme_licenses").select("store_id", head).is("revoked_at", null) : Promise.resolve(null),
  ]);

  const total = count(storesTotal);
  const statusCounts = storeStatuses.map((s, i) => ({ ...s, value: count(storeCounts[i]) ?? 0 }));
  const revenue = paid.error ? null : (paid.data ?? []).reduce((sum, p) => sum + Number(p.amount_vnd), 0);
  const paidCount = paid.error ? null : (paid.data ?? []).length;
  const orderRows = orders.data ?? [];
  const cancelled = orderRows.filter((o) => o.status === "cancelled" || o.status === "rejected").length;
  const mismatchCount = count(mismatched);
  const reviewCount = count(reviewPayments);

  // New stores and orders per bucket of the period.
  const { buckets, step, granularity } = timeAxis(hours, now);
  const index = new Map(buckets.map((t, i) => [t, i]));
  const perBucket = (rows: { created_at: string }[]) => {
    const values = buckets.map(() => 0);
    for (const row of rows) { const i = index.get(Math.floor(Date.parse(row.created_at) / step) * step); if (i !== undefined) values[i] += 1; }
    return values;
  };
  const storeSeries = perBucket(newStores.data ?? []);
  const orderSeries = perBucket(orderRows);

  const banner: { tone: Tone; title: string; detail: string } = reviewCount
    ? { tone: "serious", title: `${reviewCount} khoản thanh toán gói cần xem xét`, detail: "Tiền đã vào nhưng chưa kích hoạt được gói. Xử lý tại Thanh toán gói." }
    : mismatchCount ? { tone: "serious", title: `${mismatchCount} giao dịch chuyển khoản của cửa hàng không khớp`, detail: "Sai số tài khoản, sai số tiền hoặc không tìm thấy đơn tương ứng." }
      : { tone: "good", title: "Nền tảng hoạt động bình thường", detail: `${show(orderRows.length)} đơn hàng và ${show(newStores.data?.length ?? null)} cửa hàng mới trong ${rangeLabel(hours)}.` };

  return (
    <MonitorFrame title="Hoạt động nền tảng" description="Hoạt động kinh doanh trên GrowDesk: cửa hàng, đơn hàng, chuyển khoản của cửa hàng và thanh toán gói."
      path="/admin/monitoring/platform" hours={hours} banner={banner} action={reviewCount ? <Link href="/admin/plan-payments">Xem thanh toán gói</Link> : undefined}>
      <section className="ui-stats" aria-label="Chỉ số nền tảng">
        <StatCard label="Cửa hàng" value={show(total)} note={`thêm ${show(newStores.data?.length ?? null)} trong ${rangeLabel(hours)}`} />
        <StatCard label="Đơn hàng trong kỳ" value={`${show(orderRows.length)}${orderRows.length >= sampleLimit ? "+" : ""}`} note={`${cancelled} hủy hoặc từ chối, tổng từ trước đến nay ${show(count(ordersTotal))}`} />
        <StatCard label="Doanh thu gói trong kỳ" value={revenue == null ? "—" : money(revenue)} note={paid.error ? "không đọc được thanh toán gói" : `${paidCount} khoản đã thanh toán`} />
        <StatCard label="Chuyển khoản của cửa hàng" value={show(count(transfers))} note={mismatchCount ? <Pill tone="warning">{mismatchCount} không khớp</Pill> : "SePay báo về trong kỳ"} />
      </section>

      <div className="mon-grid">
        <TimeChart title="Đơn hàng mới" subtitle="Số đơn tạo trong từng mốc, mọi cửa hàng" kind="column" format="count"
          granularity={granularity} buckets={buckets.map((t) => new Date(t).toISOString())} emptyText="Chưa có đơn hàng nào trong khoảng thời gian này."
          series={[{ key: "orders", label: "Đơn hàng", color: "var(--mon-series-1)", values: orderSeries }]} />
        <TimeChart title="Cửa hàng mới" subtitle="Số cửa hàng được tạo trong từng mốc" kind="column" format="count"
          granularity={granularity} buckets={buckets.map((t) => new Date(t).toISOString())} emptyText="Chưa có cửa hàng mới trong khoảng thời gian này."
          series={[{ key: "stores", label: "Cửa hàng", color: "var(--mon-series-1)", values: storeSeries }]} />
      </div>

      <div className="mon-grid">
        <Panel id="mon-plat-stores" title="Trạng thái cửa hàng" aside={<Link href="/admin/stores">Quản lý cửa hàng</Link>}>
          <div className="mon-parts" role="img" aria-label={statusCounts.map((s) => `${s.label}: ${s.value}`).join(", ")}>
            {statusCounts.filter((s) => s.value > 0).map((s) => <span key={s.key} style={{ flexGrow: s.value, background: s.color }} />)}
          </div>
          <ul className="al-rows">{statusCounts.map((s) => <li key={s.key}>
            <div><i className="mon-swatch" style={{ background: s.color }} aria-hidden="true" />{s.label}</div>
            <span className="mon-value">{s.value}{total ? ` (${Math.round((100 * s.value) / total)}%)` : ""}</span>
          </li>)}</ul>
        </Panel>

        <Panel id="mon-plat-money" title="Thanh toán" aside={<Link href="/admin/plan-payments">Xem thanh toán gói</Link>}>
          <ul className="al-rows">
            <li><div><b>Gói đã thanh toán trong kỳ</b><small>Không tính dùng thử và thời gian tặng (0₫)</small></div><span className="mon-value">{paidCount == null ? "—" : paidCount}</span></li>
            <li><div><b>Đang chờ chuyển khoản</b><small>Mã thanh toán gói chưa nhận tiền</small></div><span className="mon-value">{show(count(pendingPayments))}</span></li>
            <li><div><b>Cần xem xét</b><small>Đã nhận tiền nhưng chưa kích hoạt được gói</small></div>{reviewCount ? <Pill tone="warning">{reviewCount}</Pill> : <span className="mon-value">{show(reviewCount)}</span>}</li>
            <li><div><b>Chuyển khoản không khớp (cửa hàng)</b><small>Trong {rangeLabel(hours)}</small></div>{mismatchCount ? <Pill tone="warning">{mismatchCount}</Pill> : <span className="mon-value">{show(mismatchCount)}</span>}</li>
            {themes && <>
              <li><div><b>Giao diện đang bật</b><small>Trong thư viện giao diện</small></div><span className="mon-value">{show(templates ? count(templates) : null)}</span></li>
              <li><div><b>Giấy phép giao diện còn hiệu lực</b><small>Cửa hàng đang dùng giao diện trả phí</small></div><span className="mon-value">{show(licenses ? count(licenses) : null)}</span></li>
            </>}
          </ul>
        </Panel>
      </div>
    </MonitorFrame>
  );
}
