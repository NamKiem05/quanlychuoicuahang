"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import PhotoTile from "@/components/ui/photo-tile";
import { createClient } from "@/lib/supabase/client";
import { expenseCategories, financeReceiptBucket, formatMoneyInput, receiptTypes } from "@/lib/finance";
import { formatBytes, maxInputBytes, maxUploadBytes, prepareImageUpload } from "@/lib/image-compress";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { saveExpense, type ExpenseFormState } from "./actions";

export type ExpenseInitial = {
  id: string | null; title: string; amount: number | null; category: string; spentOn: string; note: string;
  receiptPath: string | null; receiptUrl: string | null;
};

/** Money field: shows "1.250.000" while typing, sends the digits. onValueChange reports the amount as it is typed. */
export function MoneyInput({ name, defaultValue, label, required, id, onValueChange }: {
  name: string; defaultValue: number | null; label?: string; required?: boolean; id?: string; onValueChange?: (value: number) => void;
}) {
  const [text, setText] = useState(formatMoneyInput(defaultValue));
  return (
    <span className="ui-group" data-align="end">
      <input id={id} name={name} inputMode="numeric" autoComplete="off" required={required} aria-label={label} value={text} placeholder="0"
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, "").slice(0, 12);
          setText(digits ? Number(digits).toLocaleString("vi-VN") : "");
          onValueChange?.(digits ? Number(digits) : 0);
        }} />
      <span aria-hidden="true">đ</span>
    </span>
  );
}

const isPdf = (path: string | null | undefined) => Boolean(path && /\.pdf$/i.test(path));

/**
 * Add or edit an expense. On its own page (edit) it saves and goes back to the list; in the add dialog
 * (`onDone`) it saves without leaving the list and lets the dialog close.
 */
export default function ExpenseForm({ storeId, initial, onDone, onCancel }: {
  storeId: string; initial: ExpenseInitial; onDone?: () => void; onCancel?: () => void;
}) {
  const inDialog = Boolean(onDone);
  const [category, setCategory] = useState(initial.category);
  const [receipt, setReceipt] = useState({ path: initial.receiptPath, url: initial.receiptUrl, uploaded: false });
  // A failed save removes the file uploaded for it (server side): the saved receipt is shown again and
  // the chosen file is uploaded anew on the next try.
  const [state, action, pending] = useActionState<ExpenseFormState, FormData>(async (previous, data) => {
    const result = await saveExpense(previous, data);
    if (result.error && data.get("receipt_uploaded") === "1") setReceipt({ path: initial.receiptPath, url: initial.receiptUrl, uploaded: false });
    if (result.saved) onDone?.();
    return result;
  }, { error: null });
  const [file, setFile] = useState<{ file: File; preview: string | null } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // The preview of a chosen photo lives only while it is shown.
  useEffect(() => () => { if (file?.preview) URL.revokeObjectURL(file.preview); }, [file]);

  /** The receipt is uploaded first (straight to the private bucket), then the form is sent with its path. */
  const send = submitKeepingValues(action);
  const uploadedForThisSend = useRef(false);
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
      const path = `${storeId}/${crypto.randomUUID()}.${prepared.extension}`;
      const { error } = await createClient().storage.from(financeReceiptBucket).upload(path, prepared.blob, { contentType: prepared.type, upsert: false });
      if (error) { setUploadError("Chưa tải được ảnh hóa đơn lên. Hãy thử lại."); return; }
      setReceipt({ path, url: null, uploaded: true });
      uploadedForThisSend.current = true;
      // Sent once React has written the new path into the hidden field.
      requestAnimationFrame(() => formRef.current?.requestSubmit());
    } finally {
      setUploading(false);
    }
  }

  function clearReceipt() {
    setFile(null);
    setReceipt({ path: null, url: null, uploaded: false });
    if (fileInput.current) fileInput.current.value = "";
  }

  // What the square shows: the chosen file, else the saved receipt, else the empty "add" tile.
  const shown = file
    ? { image: file.preview, pdf: !file.preview, name: file.file.name, href: null as string | null }
    : receipt.path
      ? { image: isPdf(receipt.path) ? null : receipt.url, pdf: isPdf(receipt.path), name: "Hóa đơn đã lưu", href: receipt.url }
      : null;

  const busy = pending || uploading;
  const submitLabel = uploading ? "Đang tải hóa đơn…" : pending ? "Đang lưu…" : initial.id ? "Lưu thay đổi" : "Thêm khoản chi";
  return (
    <form ref={formRef} onSubmit={onSubmit} className={inDialog ? "fi-form is-dialog" : "fi-card fi-form"}>
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      {inDialog && <input type="hidden" name="stay" value="1" />}
      <input type="hidden" name="receipt_path" value={receipt.path ?? ""} />
      <input type="hidden" name="receipt_uploaded" value={receipt.uploaded ? "1" : ""} />

      <div className="fi-fields">
        <label className="fi-field is-wide"><span>Tên khoản chi</span>
          <input name="title" defaultValue={initial.title} autoFocus={inDialog} required minLength={2} maxLength={120} placeholder="Ví dụ: Tiền điện tháng 12" /></label>
        <label className="fi-field"><span>Số tiền</span><MoneyInput name="amount" defaultValue={initial.amount} required /></label>
        <label className="fi-field"><span>Danh mục</span>
          <select name="category" value={category} onChange={(event) => setCategory(event.target.value)} required aria-describedby={category === "ingredients" ? "expense-ingredients-note" : undefined}>
            <option value="" disabled>Chọn danh mục</option>
            {Object.entries(expenseCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        <label className="fi-field"><span>Ngày phát sinh</span><input type="date" name="spent_on" defaultValue={initial.spentOn} required /></label>
        {category === "ingredients" && (
          <p className="fi-double-note is-wide" id="expense-ingredients-note" role="status">
            <b>Tránh trừ hai lần.</b> Món đã có công thức thì tiền nguyên liệu đã nằm trong giá vốn. Chỉ ghi ở đây nguyên liệu chưa có trong công thức món nào.
          </p>
        )}
        <label className="fi-field is-wide"><span>Ghi chú <small>(không bắt buộc)</small></span>
          <textarea name="note" defaultValue={initial.note} maxLength={500} rows={3} placeholder="Nhà cung cấp, số hóa đơn, kỳ thanh toán…" /></label>

        <div className="fi-field is-wide">
          <span>Hình ảnh hóa đơn <small>(không bắt buộc)</small></span>
          <div className="ui-photo-row">
            <PhotoTile image={shown?.image} doc={shown && !shown.image ? { label: shown.pdf ? "PDF" : "Ảnh", name: shown.name } : null}
              alt="Ảnh hóa đơn" busy={uploading} busyLabel="Đang tải…"
              input={{ ref: fileInput, accept: Object.keys(receiptTypes).join(","), "aria-label": shown ? "Đổi ảnh hóa đơn" : "Thêm ảnh hóa đơn", disabled: busy,
                onChange: (event) => {
                  const chosen = event.target.files?.[0] ?? null;
                  setUploadError(null);
                  if (!chosen) return;
                  if (!receiptTypes[chosen.type] || chosen.size > maxInputBytes) {
                    setUploadError("Chỉ nhận ảnh JPG, PNG, WebP hoặc tệp PDF, tối đa 20 MB trước khi nén.");
                    event.target.value = "";
                    return;
                  }
                  setFile({ file: chosen, preview: chosen.type.startsWith("image/") ? URL.createObjectURL(chosen) : null });
                } }} />
            <div className="ui-photo-side">
              <span>JPG, PNG, WebP hoặc PDF. Ảnh được thu nhỏ trước khi tải lên. Chỉ chủ quán xem được.</span>
              {shown && (
                <div className="ui-photo-actions">
                  {shown.href && <a className="fi-link" href={shown.href} target="_blank" rel="noreferrer">Xem hóa đơn</a>}
                  <button type="button" className="fi-text-button is-danger" onClick={clearReceipt} disabled={busy}>Bỏ ảnh</button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {(uploadError || state.error) && <p className="admin-error" role="alert">{uploadError ?? state.error}</p>}
      <div className="fi-form-actions">
        {onCancel
          ? <><button type="button" className="fi-button is-ghost" onClick={onCancel} disabled={busy}>Hủy</button>
            <button type="submit" className="fi-button" disabled={busy}>{submitLabel}</button></>
          : <><button type="submit" className="fi-button" disabled={busy}>{submitLabel}</button>
            <Link className="fi-button is-ghost" href="/dashboard/finance/expenses">Hủy</Link></>}
      </div>
    </form>
  );
}
