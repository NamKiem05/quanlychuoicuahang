"use client";

import { useActionState, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import MoneyInput from "@/components/finance/money-input";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import PhotoTile from "@/components/ui/photo-tile";
import Toast from "@/components/ui/toast";
import { receiptTypes } from "@/lib/finance";
import { formatBytes, maxInputBytes, maxUploadBytes, prepareImageUpload } from "@/lib/image-compress";
import { platformExpenseCategories, platformReceiptBucket } from "@/lib/platform-finance";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { createClient } from "@/lib/supabase/client";
import { savePlatformExpense, type ExpenseState } from "./actions";

export type ExpenseInitial = {
  id: string | null; title: string; amount: number | null; category: string; spentOn: string; note: string;
  receiptPath: string | null; receiptUrl: string | null;
  /** A waiting month of a monthly item. */
  recurring?: { id: string; month: string };
};

/**
 * Add, edit or record an expense in a dialog; the page stays where it is and refreshes. The form exists
 * only while open, so each opening starts from the row's current values.
 */
export default function ExpenseDialog({ trigger, triggerClassName, title, note, done, initial, today }: {
  trigger: ReactNode; triggerClassName: string; title: string; note: string; done: string; initial: ExpenseInitial; today: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(0);
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);
  const close = () => dialog.current?.close();
  return <>
    <button type="button" className={triggerClassName} onClick={() => setOpen(true)}>{trigger}</button>
    {open && createPortal(<dialog ref={dialog} className="ui-dialog fi-dialog" aria-labelledby={id} onClose={() => setOpen(false)} onMouseDown={closeOnBackdrop}>
      <DialogHead id={id} title={title} note={note} onClose={close} />
      <ExpenseForm initial={initial} today={today} onCancel={close} onDone={() => { close(); setSaved((value) => value + 1); }} />
    </dialog>, document.body)}
    {saved > 0 && <Toast key={saved} message={done} variant="success" />}
  </>;
}

function ExpenseForm({ initial, today, onDone, onCancel }: { initial: ExpenseInitial; today: string; onDone: () => void; onCancel: () => void }) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [receipt, setReceipt] = useState({ path: initial.receiptPath, url: initial.receiptUrl, uploaded: false });
  const [file, setFile] = useState<{ file: File; preview: string | null } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const uploadedForThisSend = useRef(false);
  const [state, action, pending] = useActionState<ExpenseState, FormData>(async (previous, data) => {
    const result = await savePlatformExpense(previous, data);
    // The server removed the file of a failed save: it is uploaded again on the next try.
    if (result.error && data.get("receipt_uploaded") === "1") setReceipt({ path: initial.receiptPath, url: initial.receiptUrl, uploaded: false });
    if (result.saved) onDone();
    return result;
  }, { error: null });
  useEffect(() => () => { if (file?.preview) URL.revokeObjectURL(file.preview); }, [file]);

  const send = submitKeepingValues(action);
  /** The receipt goes to the private bucket first, then the form is sent with its path. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (!file || uploadedForThisSend.current) { uploadedForThisSend.current = false; send(event); return; }
    event.preventDefault();
    setUploadError(null);
    setUploading(true);
    try {
      const chosen = file.file;
      const prepared = chosen.type === "application/pdf"
        ? (chosen.size <= maxUploadBytes ? { blob: chosen as Blob, type: chosen.type, extension: "pdf" } : null)
        : await prepareImageUpload(chosen, { maxSide: 1800, quality: 0.8 });
      if (!prepared) { setUploadError(`Tệp quá lớn (tối đa ${formatBytes(maxUploadBytes)}) hoặc không đúng định dạng.`); return; }
      const path = `${crypto.randomUUID()}.${prepared.extension}`;
      const { error } = await createClient().storage.from(platformReceiptBucket).upload(path, prepared.blob, { contentType: prepared.type, upsert: false });
      if (error) { setUploadError("Chưa tải được hóa đơn lên. Hãy thử lại."); return; }
      setReceipt({ path, url: null, uploaded: true });
      uploadedForThisSend.current = true;
      requestAnimationFrame(() => form.current?.requestSubmit());
    } finally {
      setUploading(false);
    }
  }

  const busy = pending || uploading;
  const savedPdf = Boolean(receipt.path?.endsWith(".pdf"));
  const image = file ? file.preview : savedPdf ? null : receipt.url;
  const doc = file ? (file.preview ? null : { label: "PDF", name: file.file.name }) : receipt.path && !image ? { label: savedPdf ? "PDF" : "Ảnh", name: "Hóa đơn đã lưu" } : null;
  return (
    <form ref={form} onSubmit={onSubmit} className="fi-form is-dialog">
      {initial.id ? <input type="hidden" name="id" value={initial.id} /> : <input type="hidden" name="request_id" value={requestId} />}
      {initial.recurring && <><input type="hidden" name="recurring_id" value={initial.recurring.id} /><input type="hidden" name="recurring_month" value={initial.recurring.month} /></>}
      <input type="hidden" name="receipt_path" value={receipt.path ?? ""} />
      <input type="hidden" name="receipt_uploaded" value={receipt.uploaded ? "1" : ""} />
      <div className="fi-fields">
        <label className="ui-field is-wide"><span>Tên khoản chi</span>
          <input className="ui-input" name="title" defaultValue={initial.title} required minLength={2} maxLength={120} placeholder="Ví dụ: Máy chủ tháng 1" autoFocus /></label>
        <label className="ui-field"><span>Số tiền</span><MoneyInput name="amount" defaultValue={initial.amount} required /></label>
        <label className="ui-field"><span>Danh mục</span>
          <select className="ui-select" name="category" defaultValue={initial.category} required>
            <option value="" disabled>Chọn danh mục</option>
            {Object.entries(platformExpenseCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        <label className="ui-field"><span>Ngày chi</span><input className="ui-input" type="date" name="spent_on" defaultValue={initial.spentOn} min="2020-01-01" max={today} required /></label>
        <label className="ui-field is-wide"><span>Ghi chú <small>(không bắt buộc)</small></span>
          <textarea className="ui-textarea" name="note" defaultValue={initial.note} maxLength={500} rows={2} placeholder="Nhà cung cấp, số hóa đơn, kỳ thanh toán" /></label>
        <div className="ui-field is-wide"><span>Hóa đơn <small>(không bắt buộc)</small></span>
          <div className="ui-photo-row">
            <PhotoTile image={image} doc={doc} alt="Hóa đơn" busy={uploading} busyLabel="Đang tải…"
              input={{ accept: Object.keys(receiptTypes).join(","), "aria-label": image || doc ? "Đổi hóa đơn" : "Thêm hóa đơn", disabled: busy,
                onChange: (event) => {
                  const chosen = event.target.files?.[0];
                  setUploadError(null);
                  if (!chosen) return;
                  if (!receiptTypes[chosen.type] || chosen.size > maxInputBytes) { setUploadError("Chỉ nhận ảnh JPG, PNG, WebP hoặc tệp PDF."); event.target.value = ""; return; }
                  setFile({ file: chosen, preview: chosen.type.startsWith("image/") ? URL.createObjectURL(chosen) : null });
                } }} />
            <div className="ui-photo-side">
              <span>JPG, PNG, WebP hoặc PDF. Chỉ người có quyền tài chính xem được.</span>
              {(image || doc) && <div className="ui-photo-actions"><button type="button" className="ui-link fi-remove" disabled={busy}
                onClick={() => { setFile(null); setReceipt({ path: null, url: null, uploaded: false }); }}>Bỏ hóa đơn</button></div>}
            </div>
          </div>
        </div>
        {!initial.id && !initial.recurring && <label className="af-check is-wide"><input type="checkbox" name="repeat" value="1" />
          <span>Nhắc ghi lại mỗi tháng<small>Tháng sau trang Chi phí sẽ nhắc bạn. Hệ thống không tự ghi khi bạn chưa xác nhận.</small></span></label>}
      </div>
      {(uploadError || state.error) && <p className="ui-alert ui-alert-danger" role="alert">{uploadError ?? state.error}</p>}
      <div className="ui-form-actions fi-form-foot">
        <button type="button" className="ui-btn" onClick={onCancel} disabled={busy}>Đóng</button>
        <button type="submit" className="ui-btn ui-btn-primary" disabled={busy}>{uploading ? "Đang tải hóa đơn…" : pending ? "Đang lưu…" : initial.id ? "Lưu thay đổi" : "Ghi khoản chi"}</button>
      </div>
    </form>
  );
}
