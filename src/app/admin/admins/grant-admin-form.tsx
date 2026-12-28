"use client";

import { useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import { grantPlatformAdmin } from "./actions";

export default function GrantAdminForm() {
  const [email, setEmail] = useState("");
  return (
    <form className="al-form" action={grantPlatformAdmin}>
      <label className="ui-field">Email nhân viên<input className="ui-input" type="email" name="email" required maxLength={254} placeholder="ten@email.com" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <div className="al-form-actions">
        <ConfirmSubmit className="ui-btn" confirmLabel="Cấp toàn quyền" pendingLabel="Đang lưu…" message={`Cấp quyền quản trị toàn nền tảng? ${email.trim()} sẽ dùng được mọi trang quản trị, kể cả quản lý nhân viên và tiền.`}>Cấp quyền quản trị viên cấp cao</ConfirmSubmit>
      </div>
    </form>
  );
}
