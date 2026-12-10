import Link from "next/link";
import type { getMerchantContext } from "./data";

type Supabase = Awaited<ReturnType<typeof getMerchantContext>>["supabase"];
type Badge = { plan_code: string; plan_name: string; is_trial: boolean; valid_until: string };

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

/**
 * Header chip with the plan the store runs on now (store_plan_badge, migration 202612100004):
 * "Gói Cơ bản", "Gói Nâng cao · Dùng thử", or "Chưa có gói". The owner can click it to open the plan
 * page; staff only see it. Rendered in Suspense by the layout so the header never waits for it.
 */
export default async function PlanBadge({ supabase, storeId, owner }: { supabase: Supabase; storeId: string; owner: boolean }) {
  const { data, error } = await supabase.rpc("store_plan_badge", { target_store: storeId });
  if (error) return null;
  const badge = (Array.isArray(data) ? data[0] : data) as Badge | undefined;
  const until = badge ? dateFormat.format(new Date(badge.valid_until)) : null;
  const label = badge ? badge.plan_name : "Chưa có gói";
  const tone = !badge ? "is-none" : badge.is_trial ? "is-trial" : "is-paid";
  const title = badge ? `${badge.is_trial ? "Dùng thử" : "Gói hiện tại"}: ${badge.plan_name}, đến ${until}` : "Cửa hàng chưa có gói dịch vụ còn hiệu lực";
  const content = (
    <>
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 10 5-10 5L2 8z M2 12l10 5 10-5 M2 16l10 5 10-5" /></svg>
      <span className="merchant-plan-badge-name">{label}</span>
      {badge?.is_trial && <span className="merchant-plan-badge-tag">Dùng thử</span>}
    </>
  );
  return owner
    ? <Link className={`merchant-plan-badge ${tone}`} href="/merchant-plan" title={title} aria-label={`${title}. Xem gói dịch vụ`}>{content}</Link>
    : <span className={`merchant-plan-badge ${tone}`} title={title} aria-label={title}>{content}</span>;
}
