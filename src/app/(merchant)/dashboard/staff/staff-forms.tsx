"use client";
import { useActionState, useId, useRef, useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { staffRoleDescriptions, staffRoleLabels, staffRoles, type StaffRole } from "@/lib/store-permissions";
import { cancelInvite, changeStaffRole, inviteStaff, removeStaff, resendStaffInvitation } from "./actions";

type Result = { error?: string; warning?: string; success?: string } | null;

/** The answer of a form action as a toast; each new answer shows again, even with the same text. */
function ResultToast({ result }: { result: Result }) {
  const [shown, setShown] = useState(result);
  const [count, setCount] = useState(0);
  if (result !== shown) { setShown(result); setCount(count + 1); }
  if (!result) return null;
  const variant = result.error ? "error" : result.warning ? "warning" : "success";
  return <Toast key={count} message={result.error ?? result.warning ?? result.success} variant={variant} />;
}

/**
 * "Mời nhân viên" and its dialog. With staff roles available (202612060001) the owner also picks the
 * role. An error stays in the open dialog with what was typed; once the invitation exists the dialog
 * closes and a toast says whether the email went out.
 */
export function InviteStaff({ rolesEnabled }: { rolesEnabled: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const [role, setRole] = useState<StaffRole>("waiter");
  const [errorShown, setErrorShown] = useState(true);
  const [result, action, pending] = useActionState<Result, FormData>(async (previous, data) => {
    const answer = await inviteStaff(previous, data);
    if (!answer?.error) { form.current?.reset(); setRole("waiter"); dialog.current?.close(); }
    return answer;
  }, null);
  const close = () => dialog.current?.close();
  return <>
    <button type="button" className="ui-btn ui-btn-primary" onClick={() => { setErrorShown(false); dialog.current?.showModal(); }}><SidebarIcon name="plus" />Mời nhân viên</button>
    <dialog ref={dialog} className="ui-dialog" aria-labelledby={id} onMouseDown={closeOnBackdrop}>
      <DialogHead id={id} title="Mời nhân viên" note="Người được mời nhận email và có 7 ngày để chấp nhận." onClose={close} />
      <form ref={form} onSubmit={(event) => { setErrorShown(true); submitKeepingValues(action)(event); }}>
        <div className="ui-dialog-body store-staff-invite">
          {errorShown && result?.error && <p className="ui-alert ui-alert-danger" role="alert">{result.error}</p>}
          <label className="ui-field">Email nhân viên<input className="ui-input" type="email" name="email" maxLength={254} required placeholder="nhanvien@example.com" autoComplete="off" /></label>
          {rolesEnabled && <label className="ui-field">Vai trò
            <select className="ui-select" name="staff_role" value={role} onChange={(event) => setRole(event.target.value as StaffRole)} aria-describedby={`${id}-role`}>
              {staffRoles.map((value) => <option key={value} value={value}>{staffRoleLabels[value]}</option>)}
            </select>
            <small className="ui-hint" id={`${id}-role`}>{staffRoleDescriptions[role]}</small>
          </label>}
        </div>
        <div className="ui-dialog-actions">
          <button type="button" className="ui-btn" onClick={close}>Hủy</button>
          <button type="submit" className="ui-btn ui-btn-primary" disabled={pending} aria-busy={pending}>{pending ? "Đang gửi…" : "Gửi lời mời"}</button>
        </div>
      </form>
    </dialog>
    {!result?.error && <ResultToast result={result} />}
  </>;
}

/** The owner changes the role of one staff member; asks first, since it changes what they can do. */
export function ChangeStaffRole({ userId, name, current }: { userId: string; name: string; current: StaffRole }) {
  const [role, setRole] = useState<StaffRole>(current);
  return <form className="store-staff-change-role" action={changeStaffRole}>
    <input type="hidden" name="user_id" value={userId} />
    <label><span className="sr-only">Vai trò của {name}</span>
      <select className="ui-select" name="staff_role" value={role} onChange={(event) => setRole(event.target.value as StaffRole)}>
        {staffRoles.map((value) => <option key={value} value={value}>{staffRoleLabels[value]}</option>)}
      </select>
    </label>
    {role !== current && <ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-primary" confirmLabel="Đổi vai trò"
      message={`Đổi vai trò của ${name} thành ${staffRoleLabels[role]}? ${staffRoleDescriptions[role]}`}>Lưu</ConfirmSubmit>}
  </form>;
}

export function RemoveStaff({ userId, name }: { userId: string; name: string }) {
  return <form action={removeStaff}><input type="hidden" name="user_id" value={userId} />
    <ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-danger-quiet" label={`Gỡ ${name}`} confirmLabel="Gỡ nhân viên" danger
      message={`Gỡ ${name} khỏi cửa hàng này? Họ không còn mở được trang quản lý của quán. Muốn cho làm lại, bạn cần gửi lời mời mới.`}>Gỡ</ConfirmSubmit></form>;
}
export function CancelInvite({ id, email }: { id: string; email: string }) {
  return <form action={cancelInvite}><input type="hidden" name="invitation_id" value={id} />
    <ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-danger-quiet" danger message={`Hủy lời mời cho ${email}? Người này sẽ không chấp nhận được lời mời nữa.`}>Hủy lời mời</ConfirmSubmit></form>;
}
export function ResendInvite({ id }: { id: string }) {
  const [result, action, pending] = useActionState(resendStaffInvitation, null);
  return <form action={action}><input type="hidden" name="invitation_id" value={id} /><button type="submit" className="ui-btn ui-btn-sm" disabled={pending} aria-busy={pending}>{pending ? "Đang gửi…" : "Gửi lại email"}</button><ResultToast result={result} /></form>;
}
