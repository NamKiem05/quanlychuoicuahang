"use client";

import { changeAccountEmail } from "../actions";

/**
 * New sign-in email for an owner who lost the old mailbox (changeAccountEmail). The admin must tick
 * that the account holder was verified by phone; the browser asks once more before sending.
 */
export default function ChangeEmailForm({ userId, name, currentEmail }: { userId: string; name: string; currentEmail: string | null }) {
  return <form className="account-email-form" action={changeAccountEmail} onSubmit={(event) => {
    const email = String(new FormData(event.currentTarget).get("new_email") ?? "").trim();
    if (!window.confirm(`Đổi email đăng nhập của "${name}" thành ${email}?\n\nTài khoản sẽ bị đăng xuất trên mọi thiết bị. Ai giữ email mới sẽ đặt được mật khẩu mới qua Quên mật khẩu.`)) event.preventDefault();
  }}>
    <input type="hidden" name="user_id" value={userId} />
    <h3>Đổi email đăng nhập</h3>
    <p>Dùng khi chủ tài khoản mất quyền vào {currentEmail ? <b>{currentEmail}</b> : "email cũ"}. Email mới được xác nhận ngay; sau đó chủ tài khoản bấm Quên mật khẩu với email mới để đặt mật khẩu.</p>
    <label>Email mới
      <input name="new_email" type="email" autoComplete="off" required maxLength={254} placeholder="ten@vidu.com" />
    </label>
    <label className="account-email-check">
      <input name="identity_checked" type="checkbox" required />
      <span>Tôi đã gọi lại số điện thoại đã đăng ký và xác minh đúng chủ tài khoản (tên quán, mã một đơn gần đây hoặc số tiền gói đã trả).</span>
    </label>
    <button className="account-detail-button is-danger" type="submit">Đổi email đăng nhập</button>
  </form>;
}
