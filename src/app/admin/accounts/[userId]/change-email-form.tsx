"use client";

import { useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import { changeAccountEmail } from "../actions";

/**
 * New sign-in email for an owner who lost the old mailbox (changeAccountEmail). The admin must tick
 * that the account holder was verified by phone; the page asks once more, with the typed address, before sending.
 */
export default function ChangeEmailForm({ userId, name, currentEmail }: { userId: string; name: string; currentEmail: string | null }) {
  const [email, setEmail] = useState("");
  return <form className="al-form" action={changeAccountEmail}>
    <input type="hidden" name="user_id" value={userId} />
    <div>
      <h3 className="al-sub">Đổi email đăng nhập</h3>
      <p className="ui-note">Dùng khi chủ tài khoản mất quyền vào {currentEmail ? <b>{currentEmail}</b> : "email cũ"}. Email mới được xác nhận ngay; sau đó chủ tài khoản bấm Quên mật khẩu với email mới để đặt mật khẩu.</p>
    </div>
    <label className="ui-field"><span className="ui-required">Email mới</span>
      <input className="ui-input" name="new_email" type="email" autoComplete="off" required maxLength={254} placeholder="ten@vidu.com" value={email} onChange={(event) => setEmail(event.target.value)} />
    </label>
    <label className="al-check">
      <input name="identity_checked" type="checkbox" required />
      <span>Tôi đã gọi lại số điện thoại đã đăng ký và xác minh đúng chủ tài khoản (tên quán, mã một đơn gần đây hoặc số tiền gói đã trả).</span>
    </label>
    <div className="al-form-actions"><ConfirmSubmit className="ui-btn ui-btn-danger-quiet" danger confirmLabel="Đổi email"
      message={`Đổi email đăng nhập thành ${email.trim()}? Tài khoản "${name}" sẽ bị đăng xuất trên mọi thiết bị. Ai giữ email mới sẽ đặt được mật khẩu mới qua Quên mật khẩu.`}>Đổi email đăng nhập</ConfirmSubmit></div>
  </form>;
}
