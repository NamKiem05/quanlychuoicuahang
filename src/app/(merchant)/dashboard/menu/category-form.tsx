"use client";

import { useActionState, useId, useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import { deleteCategory, saveCategory } from "../actions";
import ProductImageField from "./product-image-field";

export type Category = { id: string; name: string; image: string | null };

/** Body and actions of the category dialog. */
export default function CategoryForm({ storeId, imagesAvailable, category }: { storeId: string; imagesAvailable: boolean; category?: Category }) {
  const formId = useId();
  const [error, action, pending] = useActionState(saveCategory.bind(null, category?.id ?? null, category?.image ?? null), null);
  const [name, setName] = useState(category?.name ?? "");
  const [uploading, setUploading] = useState(false);

  return (
    <>
      <form id={formId} className="ui-dialog-body dm-form" action={action}>
        <label className="ui-field">
          Tên danh mục
          <input className="ui-input" name="name" required maxLength={100} placeholder="Ví dụ: Đồ uống" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        {imagesAvailable ? (
          <fieldset className="dm-photo" disabled={pending}>
            <legend>Ảnh danh mục <span className="ui-hint">Không bắt buộc · JPG, PNG hoặc WebP</span></legend>
            <ProductImageField storeId={storeId} initialUrl={category?.image ?? ""} kind="category" onUploadingChange={setUploading} />
          </fieldset>
        ) : (
          <p className="ui-hint">Cần cập nhật cơ sở dữ liệu để thêm ảnh danh mục.</p>
        )}
        {error && <p className="ui-alert ui-alert-danger" role="alert">{error}</p>}
      </form>
      <div className="ui-dialog-actions">
        {category && <CategoryDeleteForm category={category} disabled={pending || uploading} />}
        <button className="ui-btn ui-btn-primary" type="submit" form={formId} disabled={uploading || pending}>
          {pending ? "Đang lưu…" : category ? "Lưu danh mục" : "Thêm danh mục"}
        </button>
      </div>
    </>
  );
}

function CategoryDeleteForm({ category, disabled }: { category: Category; disabled: boolean }) {
  const [error, action] = useActionState(deleteCategory.bind(null, category.id), null);

  return (
    <form className="dm-delete" action={action}>
      {error && <p className="ui-alert ui-alert-danger" role="alert">{error}</p>}
      <ConfirmSubmit className="ui-btn ui-btn-danger-quiet" danger disabled={disabled} pendingLabel="Đang xóa…" confirmLabel="Xóa danh mục"
        message={`Xóa danh mục “${category.name}”? Thao tác này không hoàn tác được.`}>Xóa</ConfirmSubmit>
    </form>
  );
}
