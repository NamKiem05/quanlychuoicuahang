"use client";

import { setAccountAccessStatus } from "../actions";

/** Lock or unlock the account from its page; returns to this page (return_to=detail). */
export default function AccountDetailActions({ userId, name, suspended }: { userId: string; name: string; suspended: boolean }) {
  const confirmAccess = suspended
    ? `Mở khóa tài khoản "${name}" để người dùng có thể đăng nhập lại?`
    : `Khóa tài khoản "${name}"? Người dùng sẽ không thể đăng nhập cho đến khi được mở khóa.`;

  return <div className="account-detail-actions">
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
