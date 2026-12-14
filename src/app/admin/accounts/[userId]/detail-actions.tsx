"use client";

import { removeAccountTwoFactor, setAccountAccessStatus } from "../actions";

/** Lock or unlock the account from its page; returns to this page (return_to=detail). */
export default function AccountDetailActions({ userId, name, suspended, twoFactor }: { userId: string; name: string; suspended: boolean; twoFactor: boolean }) {
  const confirmAccess = suspended
    ? `Mở khóa tài khoản "${name}" để người dùng có thể đăng nhập lại?`
    : `Khóa tài khoản "${name}"? Người dùng sẽ không thể đăng nhập cho đến khi được mở khóa.`;

  const confirmTwoFactor = `Gỡ xác thực hai lớp của "${name}"?\n\nChỉ làm khi đã gọi lại số điện thoại đã đăng ký và xác minh đúng chủ tài khoản. Sau khi gỡ, ai biết mật khẩu là đăng nhập được.`;

  return <div className="account-detail-actions">
    {twoFactor && <form action={removeAccountTwoFactor}>
      <input type="hidden" name="user_id" value={userId} />
      <input type="hidden" name="return_to" value="detail" />
      <button className="account-detail-button" type="submit" onClick={(event) => {
        if (!window.confirm(confirmTwoFactor)) event.preventDefault();
      }}>Gỡ xác thực hai lớp</button>
    </form>}
    <form action={setAccountAccessStatus}>
      <input type="hidden" name="user_id" value={userId} />
      <input type="hidden" name="return_to" value="detail" />
      <input type="hidden" name="account_action" value={suspended ? "reactivate" : "suspend"} />
      <button className={suspended ? "account-detail-button is-primary" : "account-detail-button is-danger"} type="submit" onClick={(event) => {
        if (!window.confirm(confirmAccess)) event.preventDefault();
      }}>{suspended ? "Mở khóa tài khoản" : "Khóa tài khoản"}</button>
    </form>
  </div>;
}
