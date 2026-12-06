"use client";
import { useActionState, useState } from "react";
import Toast from "@/components/ui/toast";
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

/** Invitation by email; with staff roles available (202612060001) the owner also picks the role. */
export function InviteStaff({ rolesEnabled }: { rolesEnabled: boolean }) {
  const [result, action, pending] = useActionState(inviteStaff, null);
  const [role, setRole] = useState<StaffRole>("waiter");
  return <form className="store-staff-invite" action={action}>
    <label className="store-staff-email-field">Email nhân viên<input type="email" name="email" maxLength={254} required placeholder="nhanvien@example.com" /></label>
    {rolesEnabled && <label className="store-staff-role-field">Vai trò
      <select name="staff_role" value={role} onChange={(event) => setRole(event.target.value as StaffRole)}>
        {staffRoles.map((value) => <option key={value} value={value}>{staffRoleLabels[value]}</option>)}
      </select>
    </label>}
    <button type="submit" disabled={pending}>{pending ? "Đang tạo…" : "Tạo lời mời"}</button>
    {rolesEnabled && <p className="store-staff-role-hint"><b>{staffRoleLabels[role]}:</b> {staffRoleDescriptions[role]}</p>}
    <ResultToast result={result} />
  </form>;
}

/** The owner changes the role of one staff member; asks first, since it changes what they can do. */
export function ChangeStaffRole({ userId, name, current }: { userId: string; name: string; current: string }) {
  const [role, setRole] = useState(current);
  return <form className="store-staff-change-role" action={changeStaffRole} onSubmit={(event) => {
    if (role === current || !window.confirm(`Đổi vai trò của ${name} thành ${staffRoleLabels[role as StaffRole]}?\n${staffRoleDescriptions[role as StaffRole]}`)) event.preventDefault();
  }}>
    <input type="hidden" name="user_id" value={userId} />
    <label><span className="sr-only">Vai trò của {name}</span>
      <select name="staff_role" value={role} onChange={(event) => setRole(event.target.value)}>
        {staffRoles.map((value) => <option key={value} value={value}>{staffRoleLabels[value]}</option>)}
      </select>
    </label>
    {role !== current && <button type="submit">Lưu</button>}
  </form>;
}

export function RemoveStaff({ userId, name }: { userId: string; name: string }) {
  return <form action={removeStaff} onSubmit={(event) => { if (!window.confirm(`Gỡ ${name} khỏi cửa hàng này?`)) event.preventDefault(); }}><input type="hidden" name="user_id" value={userId} /><button className="store-staff-danger" type="submit">Gỡ</button></form>;
}
export function CancelInvite({ id, email }: { id: string; email: string }) {
  return <form action={cancelInvite} onSubmit={(event) => { if (!window.confirm(`Hủy lời mời cho ${email}?`)) event.preventDefault(); }}><input type="hidden" name="invitation_id" value={id} /><button className="store-staff-danger" type="submit">Hủy lời mời</button></form>;
}
export function ResendInvite({ id }: { id: string }) {
  const [result, action, pending] = useActionState(resendStaffInvitation, null);
  return <form className="store-staff-resend" action={action}><input type="hidden" name="invitation_id" value={id} /><button type="submit" disabled={pending}>{pending ? "Đang gửi…" : "Gửi lại email"}</button><ResultToast result={result} /></form>;
}
