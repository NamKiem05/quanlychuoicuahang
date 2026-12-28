"use client";

import { useActionState, useRef, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { commonUnits, formatQuantity, ingredientImageBucket, ingredientImageTypes } from "@/lib/inventory";
import { maxInputBytes, prepareImageUpload } from "@/lib/image-compress";
import PhotoTile from "@/components/ui/photo-tile";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { MoneyInput } from "../../finance/expenses/expense-form";
import { useStockDialog } from "../stock-dialog";
import { saveIngredient, type IngredientFormState } from "./actions";

export type IngredientInitial = {
  id: string | null; code: string; name: string; category: string; baseUnit: string; purchaseUnit: string; purchaseFactor: number | null;
  referencePrice: number | null; minStock: number; note: string; imagePath: string | null; imageUrl: string | null; lockedUnit: boolean;
};

/**
 * Ingredient form. The picture is shrunk in the browser, uploaded to the private bucket, then the form is
 * sent with its path. Shown in the add/edit dialog of the stock pages. The reference price is only shown to the owner (the database ignores it from staff).
 */
export default function IngredientForm({ storeId, initial, canSeeCost, categories }: {
  storeId: string; initial: IngredientInitial; canSeeCost: boolean; categories: string[];
}) {
  const dialog = useStockDialog();
  const [image, setImage] = useState({ path: initial.imagePath, url: initial.imageUrl, uploaded: false });
  // A failed save removes the file uploaded for it (server side): the saved picture is shown again and
  // the chosen file is uploaded anew on the next try.
  const [state, action, pending] = useActionState<IngredientFormState, FormData>(async (previous, data) => {
    const result = await saveIngredient(previous, data);
    if (result.error && data.get("image_uploaded") === "1") setImage({ path: initial.imagePath, url: initial.imageUrl, uploaded: false });
    if (result.saved) dialog?.saved(result.saved);
    return result;
  }, { error: null });
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [baseUnit, setBaseUnit] = useState(initial.baseUnit);
  const [purchaseUnit, setPurchaseUnit] = useState(initial.purchaseUnit);
  const formRef = useRef<HTMLFormElement>(null);

  /** The chosen file and its local preview (the previous preview link is released). */
  function choose(next: File | null) {
    setFile(next);
    setPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return next ? URL.createObjectURL(next) : null;
    });
  }

  const send = submitKeepingValues(action);
  const uploadedForThisSend = useRef(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (!file || uploadedForThisSend.current) { uploadedForThisSend.current = false; send(event); return; }
    event.preventDefault();
    setUploadError(null);
    setUploading(true);
    try {
      const prepared = await prepareImageUpload(file, { maxSide: 800, quality: 0.82 });
      if (!prepared) { setUploadError("Ảnh quá lớn hoặc không đúng định dạng."); return; }
      const path = `${storeId}/${crypto.randomUUID()}.${prepared.extension}`;
      const { error } = await createClient().storage.from(ingredientImageBucket).upload(path, prepared.blob, { contentType: prepared.type, upsert: false });
      if (error) { setUploadError("Chưa tải được ảnh lên. Hãy thử lại."); return; }
      setImage({ path, url: null, uploaded: true });
      uploadedForThisSend.current = true;
      // Sent once React has written the new path into the hidden field.
      requestAnimationFrame(() => formRef.current?.requestSubmit());
    } finally {
      setUploading(false);
    }
  }

  const busy = pending || uploading;
  const shownImage = preview ?? image.url;
  const purchaseLabel = purchaseUnit.trim() || "đơn vị mua";
  const baseLabel = baseUnit.trim() || "đơn vị tồn";

  function pickFile(chosen: File | null, input: HTMLInputElement) {
    setUploadError(null);
    if (chosen && (!ingredientImageTypes[chosen.type] || chosen.size > maxInputBytes)) {
      setUploadError("Chỉ nhận ảnh JPG, PNG hoặc WebP, tối đa 20 MB trước khi nén.");
      input.value = "";
      choose(null);
      return;
    }
    choose(chosen);
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="sk-form">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <input type="hidden" name="image_path" value={image.path ?? ""} />
      <input type="hidden" name="image_uploaded" value={image.uploaded ? "1" : ""} />
      <datalist id="sk-units">{commonUnits.map((unit) => <option key={unit} value={unit} />)}</datalist>
      <datalist id="sk-categories">{categories.map((name) => <option key={name} value={name} />)}</datalist>

      <div className="sk-form-intro">
        <div className="sk-upload">
          <PhotoTile image={shownImage} alt="Ảnh nguyên liệu" busy={uploading} busyLabel="Đang tải…"
            input={{ accept: Object.keys(ingredientImageTypes).join(","), "aria-label": shownImage ? "Đổi ảnh nguyên liệu" : "Thêm ảnh nguyên liệu", disabled: busy,
              onChange: (event) => pickFile(event.target.files?.[0] ?? null, event.target) }} />
          {(image.path || file)
            ? <button type="button" className="ui-btn ui-btn-danger-quiet ui-btn-sm" disabled={busy} onClick={() => { setImage({ path: null, url: null, uploaded: false }); choose(null); }}>Bỏ ảnh</button>
            : <small className="ui-hint">Không bắt buộc</small>}
        </div>
        <div className="ui-form-grid">
          <label className="ui-field ui-span-full"><span>Tên nguyên liệu</span>
            <input className="ui-input" name="name" defaultValue={initial.name} required minLength={2} maxLength={120} placeholder="Ví dụ: Thịt gà phi lê" /></label>
          <label className="ui-field"><span>Mã <small>(bỏ trống để tự đặt)</small></span>
            <input className="ui-input" name="code" defaultValue={initial.code} maxLength={30} placeholder="NL0001" autoComplete="off" /></label>
          <label className="ui-field"><span>Nhóm <small>(không bắt buộc)</small></span>
            <input className="ui-input" name="category" defaultValue={initial.category} maxLength={60} list="sk-categories" placeholder="Thịt, Rau, Gia vị…" /></label>
        </div>
      </div>

      <fieldset className="sk-section">
        <legend>Đơn vị tính</legend>
        <div className="ui-form-grid sk-fields-3">
          <label className="ui-field"><span>Đơn vị tồn kho</span>
            <input className="ui-input" name="base_unit" value={baseUnit} onChange={(event) => setBaseUnit(event.target.value)} required maxLength={20} list="sk-units"
              placeholder="g, ml, cái…" readOnly={initial.lockedUnit} /></label>
          <label className="ui-field"><span>Đơn vị mua <small>(không bắt buộc)</small></span>
            <input className="ui-input" name="purchase_unit" value={purchaseUnit} onChange={(event) => setPurchaseUnit(event.target.value)} maxLength={20} list="sk-units" placeholder="kg, thùng, bao…" /></label>
          <label className="ui-field"><span>Quy đổi</span>
            <span className={`ui-group${purchaseUnit.trim() ? "" : " is-disabled"}`}>
              {purchaseUnit.trim() && <span aria-hidden="true">1 {purchaseLabel} =</span>}
              <input name="purchase_factor" defaultValue={initial.purchaseFactor === null ? "" : formatQuantity(initial.purchaseFactor)} inputMode="decimal"
                placeholder={purchaseUnit.trim() ? "1000" : "Ghi đơn vị mua trước"} disabled={!purchaseUnit.trim()} required={Boolean(purchaseUnit.trim())}
                aria-label={`Số ${baseLabel} trong 1 ${purchaseLabel}`} />
              {purchaseUnit.trim() && <span aria-hidden="true">{baseLabel}</span>}
            </span></label>
        </div>
        <p className="ui-hint sk-section-hint">
          {initial.lockedUnit
            ? "Nguyên liệu đã có nhập xuất nên không đổi được đơn vị tồn kho."
            : "Đơn vị tồn kho là đơn vị nhỏ nhất bạn dùng khi nấu (g, ml, cái). Nếu mua theo kg, thùng hay bao, ghi đơn vị mua và số quy đổi."}
        </p>
      </fieldset>

      <fieldset className="sk-section">
        <legend>{canSeeCost ? "Tồn kho và giá" : "Tồn kho"}</legend>
        <div className="ui-form-grid sk-fields-3">
          <label className="ui-field"><span>Tồn tối thiểu</span>
            <span className="ui-group">
              <input name="min_stock" defaultValue={initial.minStock ? formatQuantity(initial.minStock) : ""} inputMode="decimal" placeholder="0" aria-describedby="sk-min-hint" />
              {baseUnit.trim() && <span aria-hidden="true">{baseLabel}</span>}
            </span>
            <small className="ui-hint" id="sk-min-hint">Dưới mức này nguyên liệu hiện &quot;Sắp hết&quot;.</small></label>
          {canSeeCost ? (
            <label className="ui-field"><span>Giá mua tham khảo <small>/ {purchaseUnit.trim() || baseUnit.trim() || "đơn vị"}</small></span>
              <MoneyInput name="reference_price" defaultValue={initial.referencePrice} />
              <small className="ui-hint">Tự cập nhật theo phiếu nhập gần nhất.</small></label>
          ) : null}
        </div>
      </fieldset>

      <label className="ui-field sk-section"><span>Ghi chú <small>(không bắt buộc)</small></span>
        <textarea className="ui-textarea" name="note" defaultValue={initial.note} maxLength={500} rows={2} placeholder="Cách bảo quản, quy cách đóng gói…" /></label>

      {(uploadError || state.error) && <p className="ui-alert ui-alert-danger" role="alert">{uploadError ?? state.error}</p>}
      <div className="ui-form-actions sk-form-foot">
        <button type="submit" className="ui-btn ui-btn-primary" disabled={busy}>{uploading ? "Đang tải ảnh…" : pending ? "Đang lưu…" : initial.id ? "Lưu thay đổi" : "Thêm nguyên liệu"}</button>
        <button type="button" className="ui-btn" onClick={() => dialog?.close()}>Hủy</button>
      </div>
    </form>
  );
}
