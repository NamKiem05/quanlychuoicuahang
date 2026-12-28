"use client";

import ConfirmSubmit from "@/components/ui/confirm-submit";
import { removeAccountTwoFactor, setAccountAccessStatus } from "../actions";

/** Lock or unlock the account from its page; returns to this page (return_to=detail). */
export default function AccountDetailActions({ userId, name, suspended, twoFactor }: { userId: string; name: string; suspended: boolean; twoFactor: boolean }) {
  return <div className="ui-page-actions">
    {twoFactor && <form action={removeAccountTwoFactor}>
      <input type="hidden" name="user_id" value={userId} />
      <input type="hidden" name="return_to" value="detail" />
      <ConfirmSubmit className="ui-btn" danger message={`Gỡ xác thực hai lớp của "${name}"? Chỉ làm khi đã gọi lại số điện thoại đã đăng ký và xác minh đúng chủ tài khoản. Sau khi gỡ, ai biết mật khẩu là đăng nhập được.`}>Gỡ xác thực hai lớp</ConfirmSubmit>
    </form>}
    <form action={setAccountAccessStatus}>
      <input type="hidden" name="user_id" value={userId} />
      <input type="hidden" name="return_to" value="detail" />
      <input type="hidden" name="account_action" value={suspended ? "reactivate" : "suspend"} />
      {suspended
        ? <ConfirmSubmit className="ui-btn ui-btn-primary" message={`Mở khóa tài khoản "${name}"? Người dùng sẽ đăng nhập lại được.`} confirmLabel="Mở khóa">Mở khóa tài khoản</ConfirmSubmit>
        : <ConfirmSubmit className="ui-btn ui-btn-danger-quiet" danger message={`Khóa tài khoản "${name}"? Người dùng sẽ không thể đăng nhập cho đến khi được mở khóa.`}>Khóa tài khoản</ConfirmSubmit>}
    </form>
  </div>;
}
