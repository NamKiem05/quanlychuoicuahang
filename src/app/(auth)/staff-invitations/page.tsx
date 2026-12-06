import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireMerchantAccount } from "@/lib/platform-account";
import { isStaffRole, staffRoleDescriptions, staffRoleLabels } from "@/lib/store-permissions";
import { respondInvitation } from "./actions";
import "./staff-invitations.css";

/** staff_role comes with migration 202612060003; before it the role is simply not shown. */
type Invitation = { id: string; store_name: string; store_slug: string; created_at: string; expires_at: string; staff_role?: string | null };

const messages: Record<string, { text: string; tone: "error" | "success" }> = {
  failed: { text: "Lời mời không còn hiệu lực hoặc bạn không có quyền chấp nhận. Hãy tải lại trang.", tone: "error" },
  declined: { text: "Đã từ chối lời mời.", tone: "success" },
  "staff-limit": { text: "Cửa hàng đã đủ số nhân viên theo gói dịch vụ hiện tại. Hãy nhờ chủ cửa hàng nâng cấp gói rồi chấp nhận lại lời mời.", tone: "error" },
};

function expiresIn(value: string, now: number) {
  const hours = Math.max(0, Math.floor((new Date(value).getTime() - now) / 3_600_000));
  if (hours >= 24) return `Còn ${Math.floor(hours / 24)} ngày`;
  return hours >= 1 ? `Còn ${hours} giờ` : "Sắp hết hạn";
}

export default async function StaffInvitations({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login?next=staff-invitations");
  await requireMerchantAccount(supabase);
  const query = await searchParams;
  const result = await supabase.rpc("my_store_staff_invitations");
  const rows = (result.data ?? []) as Invitation[];
  const message = query.message ? messages[query.message] : undefined;
  const now = new Date().getTime();

  return <main className="staff-invitations-page">
    <section className="staff-invitations-card">
      <Link href="/dashboard" className="staff-invitations-back">← Về khu vực cửa hàng</Link>
      <header className="staff-invitations-head">
        <span className="staff-invitations-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7l9 6 9-6 M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" /></svg>
        </span>
        <h1>Lời mời cửa hàng</h1>
        <p>Chấp nhận lời mời bằng tài khoản có email trùng với lời mời và đã xác minh{data.user.email ? <> (<b>{data.user.email}</b>)</> : null}.</p>
      </header>

      {!data.user.email_confirmed_at && <p className="staff-invitations-notice is-error" role="status">Email của bạn chưa được xác minh. Hãy xác minh email trước khi nhận lời mời.</p>}
      {message && <p className={`staff-invitations-notice is-${message.tone}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>}

      {result.error ? <p className="staff-invitations-notice is-error" role="alert">Không tải được lời mời. Hãy tải lại trang hoặc liên hệ quản trị viên.</p>
        : rows.length ? <ul className="staff-invitations-list">{rows.map((invite) => {
          const role = isStaffRole(invite.staff_role) ? invite.staff_role : null;
          const expires = new Date(invite.expires_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
          return <li key={invite.id}>
            <span className="staff-invitations-avatar" aria-hidden="true">{invite.store_name.trim().charAt(0).toLocaleUpperCase("vi-VN")}</span>
            <div className="staff-invitations-info">
              <h2>{invite.store_name}</h2>
              <p className="staff-invitations-meta">
                <span>/{invite.store_slug}</span>
                <span className="staff-invitations-role">{role ? staffRoleLabels[role] : "Nhân viên"}</span>
                <span title={`Hết hạn ${expires}`}>{expiresIn(invite.expires_at, now)}</span>
              </p>
              {role && <p className="staff-invitations-duty">{staffRoleDescriptions[role]}</p>}
            </div>
            <form action={respondInvitation} className="staff-invitations-actions">
              <input type="hidden" name="invitation_id" value={invite.id} />
              <button type="submit" name="decision" value="decline" className="staff-invitations-decline">Từ chối</button>
              <button type="submit" name="decision" value="accept" className="staff-invitations-accept">Chấp nhận</button>
            </form>
          </li>;
        })}</ul>
        : <div className="staff-invitations-empty">
          <b>Chưa có lời mời nào</b>
          <p>Khi chủ cửa hàng mời email này, lời mời sẽ hiện ở đây trong 7 ngày. Hãy nhờ họ kiểm tra lại đúng địa chỉ email.</p>
        </div>}
    </section>
  </main>;
}
