import Link from "next/link";
import type { getMerchantContext } from "./data";

type Supabase = Awaited<ReturnType<typeof getMerchantContext>>["supabase"];

/**
 * Top-of-page notice while the signed-in account has store invitations waiting (for example a store
 * owner invited as staff by another store), so they do not depend on the invitation email alone.
 * my_store_staff_invitations only returns pending, unexpired invitations for the verified email.
 * Rendered inside Suspense by the layout, so it never holds up the page.
 */
export default async function StaffInviteNotice({ supabase }: { supabase: Supabase }) {
  const { data, error } = await supabase.rpc("my_store_staff_invitations");
  if (error || !Array.isArray(data)) return null;
  const invitations = data as { store_name: string }[];
  if (!invitations.length) return null;
  const title = invitations.length === 1
    ? `Bạn có lời mời tham gia cửa hàng ${invitations[0].store_name}`
    : `Bạn có ${invitations.length} lời mời tham gia cửa hàng`;
  return (
    <aside className="order-push-prompt staff-invite-notice" aria-label="Lời mời cửa hàng">
      <span className="order-push-prompt-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
      </span>
      <div>
        <b>{title}</b>
        <p>Chấp nhận để làm việc ở cửa hàng đó; bạn đổi qua lại giữa các cửa hàng ở mục Chuyển cửa hàng. Lời mời hết hạn sau 7 ngày.</p>
      </div>
      <div className="order-push-prompt-actions">
        <Link className="ui-btn ui-btn-sm ui-btn-primary" href="/staff-invitations">Xem lời mời</Link>
      </div>
    </aside>
  );
}
