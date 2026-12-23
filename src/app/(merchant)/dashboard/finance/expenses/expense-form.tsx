"use client";

import Link from "next/link";
import { useActionState, useRef, useState, type FormEvent } from "react";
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
    <span className="fi-money-input">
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

export default function ExpenseForm({ storeId, initial }: { storeId: string; initial: ExpenseInitial }) {
  const [receipt, setReceipt] = useState({ path: initial.receiptPath, url: initial.receiptUrl, uploaded: false });
  // A failed save removes the file uploaded for it (server side): the saved receipt is shown again and
  // the chosen file is uploaded anew on the next try.
  const [state, action, pending] = useActionState<ExpenseFormState, FormData>(async (previous, data) => {
    const result = await saveExpense(previous, data);
    if (result.error && data.get("receipt_uploaded") === "1") setReceipt({ path: initial.receiptPath, url: initial.receiptUrl, uploaded: false });
    return result;
  }, { error: null });
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  /** The receipt is uploaded first (straight to the private bucket), then the form is sent with its path. */
  const send = submitKeepingValues(action);
  const uploadedForThisSend = useRef(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (!file || uploadedForThisSend.current) { uploadedForThisSend.current = false; send(event); return; }
    event.preventDefault();
    setUploadError(null);
    setUploading(true);
    try {
      const prepared = file.type === "application/pdf"
        ? (file.size <= maxUploadBytes ? { blob: file as Blob, type: file.type, extension: "pdf" } : null)
        : await prepareImageUpload(file, { maxSide: 1800, quality: 0.8 });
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

  const busy = pending || uploading;
  return (
    <form ref={formRef} onSubmit={onSubmit} className="fi-card fi-form" noValidate={false}>
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <input type="hidden" name="receipt_path" value={receipt.path ?? ""} />
      <input type="hidden" name="receipt_uploaded" value={receipt.uploaded ? "1" : ""} />

      <div className="fi-fields">
        <label className="fi-field is-wide"><span>Tên khoản chi</span>
          <input name="title" defaultValue={initial.title} required minLength={2} maxLength={120} placeholder="Ví dụ: Tiền điện tháng 12" /></label>
        <label className="fi-field"><span>Số tiền</span><MoneyInput name="amount" defaultValue={initial.amount} required /></label>
        <label className="fi-field"><span>Danh mục</span>
          <select name="category" defaultValue={initial.category} required>
            {Object.entries(expenseCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        <label className="fi-field"><span>Ngày phát sinh</span><input type="date" name="spent_on" defaultValue={initial.spentOn} required /></label>
        <label className="fi-field is-wide"><span>Ghi chú <small>(không bắt buộc)</small></span>
          <textarea name="note" defaultValue={initial.note} maxLength={500} rows={3} placeholder="Nhà cung cấp, số hóa đơn, kỳ thanh toán…" /></label>
        <div className="fi-field is-wide">
          <span>Hình ảnh hóa đơn <small>(không bắt buộc)</small></span>
          {receipt.path && !file ? (
            <div className="fi-receipt">
              {receipt.url ? <a href={receipt.url} target="_blank" rel="noreferrer">Xem hóa đơn đã lưu</a> : <span>Đã chọn hóa đơn</span>}
              <button type="button" className="fi-text-button" onClick={() => setReceipt({ path: null, url: null, uploaded: false })}>Bỏ hóa đơn</button>
            </div>
          ) : null}
          <input type="file" accept={Object.keys(receiptTypes).join(",")} onChange={(event) => {
            const chosen = event.target.files?.[0] ?? null;
            setUploadError(null);
            if (chosen && (!receiptTypes[chosen.type] || chosen.size > maxInputBytes)) {
              setUploadError("Chỉ nhận ảnh JPG, PNG, WebP hoặc tệp PDF, tối đa 20 MB trước khi nén.");
              event.target.value = "";
              setFile(null);
              return;
            }
            setFile(chosen);
          }} />
          <small className="fi-hint">Ảnh được thu nhỏ trước khi tải lên. Chỉ chủ quán xem được.</small>
        </div>
      </div>

      {(uploadError || state.error) && <p className="admin-error" role="alert">{uploadError ?? state.error}</p>}
      <div className="fi-form-actions">
        <button type="submit" className="fi-button" disabled={busy}>{uploading ? "Đang tải hóa đơn…" : pending ? "Đang lưu…" : initial.id ? "Lưu thay đổi" : "Thêm khoản chi"}</button>
        <Link className="fi-button is-ghost" href="/dashboard/finance/expenses">Hủy</Link>
      </div>
    </form>
  );
}

