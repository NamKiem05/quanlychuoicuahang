"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Toast from "@/components/ui/toast";
import type { ToastVariant } from "@/lib/toast";
import { updateLegalDocument } from "./actions";
import ConfirmDialog from "./confirm-dialog";

/** Title, description, "requires acceptance" and archiving of one legal document. */
export default function DocumentSettingsForm({ documentId, title, description, requiresAcceptance, status }: {
  documentId: string;
  title: string;
  description: string;
  requiresAcceptance: boolean;
  status: "active" | "archived";
}) {
  const router = useRouter();
  const [values, setValues] = useState({ title, description, requiresAcceptance });
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | "archive" | "reactivate">(null);
  const [toast, setToast] = useState<{ key: number; message: string; variant: ToastVariant } | null>(null);
  const changed = values.title !== title || values.description !== description || values.requiresAcceptance !== requiresAcceptance;

  async function submit(nextStatus: "active" | "archived") {
    setBusy(true);
    const result = await updateLegalDocument({ documentId, ...values, status: nextStatus });
    setBusy(false);
    setConfirm(null);
    if (!result.ok) { setToast({ key: Date.now(), message: result.error, variant: "error" }); return; }
    setToast({ key: Date.now(), message: nextStatus !== status ? (nextStatus === "archived" ? "Đã lưu trữ tài liệu." : "Đã kích hoạt lại tài liệu.") : "Đã lưu thông tin tài liệu.", variant: "success" });
    router.refresh();
  }

  return (
    <form className="al-form" onSubmit={(event) => { event.preventDefault(); void submit(status); }}>
      {toast && <Toast key={toast.key} message={toast.message} variant={toast.variant} />}
      <label className="ui-field">
        Tên tài liệu
        <input className="ui-input" type="text" value={values.title} maxLength={160} required minLength={3} onChange={(event) => setValues({ ...values, title: event.target.value })} />
      </label>
      <label className="ui-field">
        Mô tả ngắn
        <textarea className="ui-textarea la-short" rows={2} value={values.description} maxLength={500} onChange={(event) => setValues({ ...values, description: event.target.value })} />
        <span className="ui-hint">Hiện dưới tên tài liệu ở trang Pháp lý công khai.</span>
      </label>
      <label className="al-check">
        <input type="checkbox" checked={values.requiresAcceptance} onChange={(event) => setValues({ ...values, requiresAcceptance: event.target.checked })} />
        <span><b>Bắt buộc chấp thuận.</b> Chủ cửa hàng và nhân viên phải đồng ý với phiên bản hiện hành (khi đăng ký hoặc trước khi vào trang quản lý).</span>
      </label>
      <div className="al-form-actions">
        <button type="submit" className="ui-btn ui-btn-primary" disabled={busy || !changed}>Lưu thông tin</button>
        {status === "active"
          ? <button type="button" className="ui-btn ui-btn-danger-quiet" disabled={busy} onClick={() => setConfirm("archive")}>Lưu trữ tài liệu</button>
          : <button type="button" className="ui-btn" disabled={busy} onClick={() => setConfirm("reactivate")}>Kích hoạt lại</button>}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "archive" ? "Lưu trữ tài liệu?" : "Kích hoạt lại tài liệu?"}
        description={confirm === "archive"
          ? <>Tài liệu sẽ bị ẩn khỏi trang công khai và không còn yêu cầu chấp thuận. Lịch sử phiên bản và chấp thuận vẫn được giữ nguyên.</>
          : <>Phiên bản đang hiệu lực sẽ hiện lại ở trang công khai{requiresAcceptance ? " và người dùng chưa đồng ý sẽ được yêu cầu chấp thuận" : ""}.</>}
        confirmLabel={confirm === "archive" ? "Lưu trữ" : "Kích hoạt lại"}
        tone={confirm === "archive" ? "danger" : "primary"}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void submit(confirm === "archive" ? "archived" : "active")}
      />
    </form>
  );
}
