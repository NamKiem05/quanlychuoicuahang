"use client";

import { useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import { createProduct, deleteProduct, setProductVisibility, updateProduct } from "../actions";
import ProductImageField from "./product-image-field";
import { dimensionFields, type ProductDimensions } from "@/lib/shipping/packaging";
import DishOptionDrafts from "./dish-option-drafts";
import VariantBuilder from "./variant-builder";
import type { MerchandiseMode } from "@/lib/merchandise-mode";

type CategoryOption = { id: string; name: string };
type Product = {
  id: string;
  name: string;
  price_vnd: number;
  sale_price_vnd?: number | null;
  category_id: string | null;
  status: string;
  image_url: string | null;
  description: string;
  hasVariants?: boolean;
  shipping_dimensions?: ProductDimensions | null;
  stock_quantity: number | null;
  low_stock_threshold: number;
};

export default function ProductForm({
  storeId,
  categories,
  product,
  showLowStockThreshold,
  showSalePrice = false,
  brands = [],
  mode = "general",
}: {
  storeId: string;
  categories: CategoryOption[];
  product?: Product;
  showLowStockThreshold: boolean;
  /** False until migration 202611300001 adds products.sale_price_vnd; the field is then left out so saving still works. */
  showSalePrice?: boolean;
  brands?: { id: string; name: string }[];
  mode?: MerchandiseMode;
}) {
  const [isUploading, setIsUploading] = useState(false);
  const [buildingVariants, setHasVariants] = useState(false);
  const hasVariants = buildingVariants || Boolean(product?.hasVariants);
  const foodMenu = mode === "food";

  const categorySelect = <select className="ui-select" name="category_id" defaultValue={product?.category_id ?? ""}>
    <option value="">Chưa phân loại</option>
    {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
  </select>;
  const noun = foodMenu ? "món" : "sản phẩm";

  return (
    <form className="dm-form" action={product ? updateProduct : createProduct}>
      <div className="ui-dialog-body">
        {product && <input type="hidden" name="product_id" value={product.id} />}
        {foodMenu && !product && <input type="hidden" name="open_dish_options" value="yes" />}
        <div className="ui-form-grid">
          <label className="ui-field">Tên {noun}<input className="ui-input" name="name" defaultValue={product?.name} required maxLength={160} placeholder={foodMenu ? "Ví dụ: Trà đào cam sả" : "Tên sản phẩm"} /></label>
          <label className="ui-field">{foodMenu ? "Nhóm món" : "Danh mục"}{categorySelect}</label>
          <label className="ui-field">{foodMenu ? "Giá cơ bản (đồng)" : "Giá bán (đồng)"}<input className="ui-input" name="price_vnd" defaultValue={product?.price_vnd} type="number" min="0" step={foodMenu ? 1 : 1000} required placeholder={foodMenu ? "35000" : "59000"} /></label>
          {foodMenu && showSalePrice && <label className="ui-field">Giá khuyến mãi (đồng)<input className="ui-input" name="sale_price_vnd" defaultValue={product?.sale_price_vnd ?? ""} type="number" min="1" step="1" placeholder="Không giảm giá" /><span className="ui-hint">Thấp hơn giá cơ bản. Để trống nếu không giảm.</span></label>}
          {foodMenu && <label className="ui-field">Số phần có thể bán<input className="ui-input" name="stock_quantity" defaultValue={product?.stock_quantity ?? ""} type="number" min="0" max="2147483647" step="1" placeholder="Không giới hạn" /><span className="ui-hint">Để trống nếu không giới hạn.</span></label>}
          {(foodMenu || product) && <label className="ui-field">Trạng thái<select className="ui-select" name="status" defaultValue={product?.status ?? "active"}><option value="active">Đang bán</option><option value="draft">Bản nháp</option><option value="archived">{foodMenu ? "Tạm ngừng bán" : "Đã ẩn"}</option></select></label>}
          {!foodMenu && !product && brands.length > 0 && <label className="ui-field">Thương hiệu<select className="ui-select" name="brand_id" defaultValue=""><option value="">Chưa chọn thương hiệu</option>{brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label>}
          {!foodMenu && !buildingVariants && <label className="ui-field">Số lượng tồn kho<input className="ui-input" name="stock_quantity" type="number" min="0" max="2147483647" step="1" defaultValue={product?.stock_quantity ?? ""} placeholder="Không giới hạn" /><span className="ui-hint">Để trống nếu không giới hạn số lượng.</span></label>}
          {!foodMenu && showLowStockThreshold && <label className="ui-field">Ngưỡng cảnh báo tồn kho<input className="ui-input" name="low_stock_threshold" type="number" min="0" max="2147483647" step="1" defaultValue={product?.low_stock_threshold ?? 5} required /><span className="ui-hint">Cảnh báo khi tồn kho bằng hoặc thấp hơn ngưỡng.</span></label>}
        </div>
        {!foodMenu && (hasVariants ? (product && <p className="ui-hint">Nhập cân nặng và kích thước của từng biến thể trong mục Quản lý biến thể.</p>) : <fieldset className="dm-photo">
          <legend>Thông tin vận chuyển cho một sản phẩm <span className="ui-hint">Nhập đủ bốn thông số để tính phí GHN</span></legend>
          <div className="ui-form-grid">
            {dimensionFields.map(([key, label, max]) => (
              <label className="ui-field" key={key}>{label}<input className="ui-input" name={key} type="number" min={1} max={max} step={1} defaultValue={product?.shipping_dimensions?.[key]} /></label>
            ))}
          </div>
          <label className="dm-check"><input type="checkbox" name="stackable" defaultChecked={product?.shipping_dimensions?.stackable === true} /> Có thể xếp chồng an toàn khi đóng gói</label>
        </fieldset>)}
        <fieldset className="dm-photo">
          <legend>Ảnh {noun} <span className="ui-hint">JPG, PNG hoặc WebP</span></legend>
          <ProductImageField storeId={storeId} initialUrl={product?.image_url ?? ""} onUploadingChange={setIsUploading} />
        </fieldset>
        <label className="ui-field">Mô tả<textarea className="ui-textarea" name="description" rows={2} maxLength={2000} defaultValue={product?.description ?? ""} placeholder={`Mô tả ngắn về ${noun}`} /></label>
        {!product && !foodMenu && <div className="dashboard-form"><VariantBuilder onEnabledChange={setHasVariants} /></div>}
        {!product && foodMenu && <DishOptionDrafts />}
      </div>
      <div className="ui-dialog-actions">
        <SaveButton busy={isUploading} label={product ? "Lưu thay đổi" : foodMenu ? "Thêm món" : "Thêm sản phẩm"} />
      </div>
    </form>
  );
}

/** Bottom of the edit dialog: delete (asks first) and stop or resume selling. */
export function ProductDialogActions({ product, mode, children }: { product: { id: string; name: string; status: string }; mode: MerchandiseMode; children?: ReactNode }) {
  const noun = mode === "food" ? "món" : "sản phẩm";
  const active = product.status === "active";
  return (
    <div className="ui-dialog-actions dm-dialog-end">
      <form className="dm-delete" action={deleteProduct}>
        <input type="hidden" name="product_id" value={product.id} />
        <ConfirmSubmit className="ui-btn ui-btn-danger-quiet" danger message={`Xóa ${noun} “${product.name}”? Thao tác này không hoàn tác được.`} pendingLabel="Đang xóa…">{`Xóa ${noun}`}</ConfirmSubmit>
      </form>
      {children}
      <form action={setProductVisibility}>
        <input type="hidden" name="product_id" value={product.id} />
        <input type="hidden" name="status" value={active ? "archived" : "active"} />
        <button className="ui-btn" type="submit">{active ? "Tạm ngừng bán" : "Bật bán"}</button>
      </form>
    </div>
  );
}

/** Waits while the photo is being shrunk, and shows the save in progress (the photo is uploaded then). */
function SaveButton({ busy, label }: { busy: boolean; label: string }) {
  const { pending } = useFormStatus();
  return <button className="ui-btn ui-btn-primary" type="submit" disabled={busy || pending}>{busy ? "Đang nén ảnh…" : pending ? "Đang lưu…" : label}</button>;
}
