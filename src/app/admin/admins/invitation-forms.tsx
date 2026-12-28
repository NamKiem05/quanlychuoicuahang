"use client";

import { useActionState, useId, useRef, useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { ResultToast } from "@/components/ui/toast";
import { staffRoleLabels } from "@/lib/platform-staff-role";
import { inviteAdmin, resendAdminInvitation, revokeAdminInvitation } from "./invitations-actions";

type InviteResult = Awaited<ReturnType<typeof inviteAdmin>>;

/** Invites a staff member by email, in a dialog. It closes once the invitation is sent; an error stays in it. */
export function InviteAdminButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");
  // React resets the form after every send, and a select then falls back to its default option: a new
  // one, with the chosen role as its default, keeps the choice after an error.
  const [round, setRound] = useState(0);
  const [state, action, pending] = useActionState(async (previous: InviteResult | null, form: FormData) => {
    const result = await inviteAdmin(previous, form);
    if (result?.ok) { dialog.current?.close(); setEmail(""); setRole(""); }
    setRound((value) => value + 1);
    return result;
  }, null);
  const close = () => dialog.current?.close();

  return <>
    <button type="button" className="ui-btn ui-btn-primary" onClick={() => dialog.current?.showModal()}><SidebarIcon name="plus" />Mời nhân viên</button>
    <dialog ref={dialog} className="ui-dialog" aria-labelledby={id} onMouseDown={closeOnBackdrop}>
      <DialogHead id={id} title="Mời nhân viên qua email" note="Dùng email riêng của nhân viên, không dùng email của tài khoản cửa hàng." onClose={close} />
      <form action={action}>
        <div className="ui-dialog-body al-dialog-form">
          <label className="ui-field">Email nhân viên<input className="ui-input" name="email" type="email" maxLength={254} required placeholder="nhanvien@example.com" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label className="ui-field">Vai trò<select className="ui-select" key={round} name="role" required defaultValue={role} onChange={(event) => setRole(event.target.value)}>
            <option value="" disabled>Chọn vai trò</option>
            {Object.entries(staffRoleLabels).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select></label>
          {state && !state.ok && !pending && <span className="ui-error" role="alert">{state.message}</span>}
          <p className="ui-note">Lời mời có hiệu lực trong 7 ngày. Nhân viên tự đặt mật khẩu qua email; sau đó bạn giao vai trò trong hồ sơ nhân viên.</p>
        </div>
        <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary" disabled={pending}>{pending ? "Đang gửi…" : "Gửi lời mời"}</button></div>
      </form>
    </dialog>
    {state?.ok && <ResultToast result={state} message={state.message} error={false} />}
  </>;
}

export function InvitationActions({ id, email, expired }: { id: string; email: string; expired: boolean }) {
  const [resend, sendAction, sending] = useActionState(resendAdminInvitation, null);
  const [revoke, revokeAction] = useActionState(revokeAdminInvitation, null);
  const result = revoke ?? resend;
  return <>
    {!expired && <form action={sendAction}><input type="hidden" name="id" value={id} /><button type="submit" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={sending} aria-label={`Gửi lại lời mời cho ${email}`}>{sending ? "Đang gửi…" : "Gửi lại"}</button></form>}
    <form action={revokeAction}><input type="hidden" name="id" value={id} />
      <ConfirmSubmit className="ui-btn ui-btn-danger-quiet ui-btn-sm" danger confirmLabel="Hủy lời mời" label={`Hủy lời mời ${email}`} message={`Hủy lời mời này? Liên kết đã gửi tới ${email} sẽ không dùng được nữa.`}>Hủy</ConfirmSubmit></form>
    <ResultToast result={result} message={result?.message} error={!result?.ok} />
  </>;
}
