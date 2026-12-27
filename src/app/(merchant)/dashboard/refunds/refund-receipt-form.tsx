"use client";

import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatBytes, maxInputBytes, prepareImageUpload } from "@/lib/image-compress";
import { refundReceiptBucket } from "@/lib/refund-receipt";

type Receipt = { file: File | null; preview: string | null; busy: boolean; error: string | null; choose: (file: File | null) => void };
const ReceiptContext = createContext<Receipt | null>(null);

/**
 * A refund form that cannot be sent without a photo of the transfer (202612270002). On submit the photo
 * is shrunk in the browser, uploaded straight to the store's private folder, and only then the form goes
 * to its server action with the file name in "refund_receipt". The server and the database check the
 * file again; a file left behind by a refused attempt is removed by the server action.
 */
export default function RefundReceiptForm({ action, storeId, className, children }: {
  action: (formData: FormData) => void | Promise<void>; storeId: string; className?: string; children: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  const uploaded = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function choose(next: File | null) {
    setError(null);
    setPath("");
    if (next && next.size > maxInputBytes) { setError(`Ảnh quá lớn (tối đa ${formatBytes(maxInputBytes)}).`); next = null; }
    setFile(next);
    setPreview(next ? URL.createObjectURL(next) : null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    // Second pass: the photo is uploaded and its name is in the hidden field, so the action runs.
    if (uploaded.current) { uploaded.current = false; return; }
    event.preventDefault();
    if (busy) return;
    if (!file) { setError("Chọn ảnh biên lai chuyển khoản trước khi ghi nhận."); return; }
    setBusy(true);
    setError(null);
    try {
      const prepared = await prepareImageUpload(file, { maxSide: 1800, quality: 0.8 });
      if (!prepared) { setError("Ảnh không đúng định dạng (JPG, PNG hoặc WebP) hoặc quá lớn."); return; }
      const name = `${storeId}/${crypto.randomUUID()}.${prepared.extension}`;
      const { error: uploadError } = await createClient().storage.from(refundReceiptBucket).upload(name, prepared.blob, { contentType: prepared.type, upsert: false });
      if (uploadError) { setError("Chưa tải được ảnh biên lai lên. Hãy thử lại."); return; }
      setPath(name);
      uploaded.current = true;
      // Sent once React has written the file name into the hidden field.
      requestAnimationFrame(() => form.current?.requestSubmit());
    } finally {
      setBusy(false);
    }
  }

  return <ReceiptContext.Provider value={{ file, preview, busy, error, choose }}>
    <form ref={form} action={action} onSubmit={onSubmit} className={className}>
      <input type="hidden" name="refund_receipt" value={path} />
      {children}
    </form>
  </ReceiptContext.Provider>;
}

/** The photo field of a RefundReceiptForm: required, with a preview. */
export function RefundReceiptField() {
  const receipt = useContext(ReceiptContext);
  if (!receipt) return null;
  return <div className="rf-receipt-field">
    <span className="rf-receipt-label">Ảnh biên lai chuyển khoản <small>(bắt buộc)</small></span>
    <label className="rf-receipt-pick">
      {receipt.preview
        // eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen file
        ? <img src={receipt.preview} alt="Ảnh biên lai đã chọn" />
        : <span className="rf-receipt-empty">Chụp màn hình giao dịch chuyển tiền trong ứng dụng ngân hàng, rồi chọn ảnh ở đây.</span>}
      <span className="ui-btn ui-btn-sm">{receipt.file ? "Chọn ảnh khác" : "Chọn ảnh"}</span>
      <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => receipt.choose(event.target.files?.[0] ?? null)} />
    </label>
    <small className="rf-receipt-hint">Khách sẽ thấy ảnh này ở trang theo dõi đơn. Che số dư và thông tin khác không liên quan trước khi chụp.</small>
    {receipt.busy && <small className="rf-receipt-status" role="status">Đang tải ảnh lên…</small>}
    {receipt.error && <small className="rf-receipt-error" role="alert">{receipt.error}</small>}
  </div>;
}
