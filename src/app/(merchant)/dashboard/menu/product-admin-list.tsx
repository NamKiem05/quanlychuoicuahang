"use client";
import Link from "next/link";
import "./product-variants-link.css";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { setProductVisibility } from "../actions";
import ProductForm from "./product-form";
import ProductOptionsManager, { type ProductOptionGroup } from "./product-options-manager";
import type { MerchandiseMode } from "@/lib/merchandise-mode";

const formatPrice = (price: number) => `${price.toLocaleString("vi-VN")}₫`;

type CategoryOption = { id: string; name: string };
type ManagedProduct = {
  id: string;
  name: string;
  price_vnd: number;
  sale_price_vnd: number | null;
  category_id: string | null;
  status: string;
  image_url: string | null;
  description: string;
  hasVariants?: boolean;
  shipping_dimensions?: import("@/lib/shipping/packaging").Dimensions | null;
  stock_quantity: number | null;
  low_stock_threshold: number;
  optionGroups: ProductOptionGroup[];
};

function ProductVisibilityButton({ name, active }: { name: string; active: boolean }) {
  const { pending } = useFormStatus();
  const label = active ? "Tạm ngừng bán" : "Bật bán";
  return (
    <button type="submit" className="product-visibility-button"
      aria-label={pending ? `Đang cập nhật sản phẩm ${name}` : `${label} sản phẩm ${name}`} disabled={pending}>
      {pending ? "Đang cập nhật…" : label}
    </button>
  );
}

function ProductActions({ product, mode, onManage }: { product: ManagedProduct; mode: MerchandiseMode; onManage: (trigger: HTMLButtonElement | null) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <div className="product-actions" ref={root}><button ref={trigger} type="button" className="product-actions-trigger" aria-label={`Thao tác cho ${product.name}`} aria-expanded={open} onClick={() => setOpen(!open)}>⋯</button>{open && <div className="product-actions-menu"><button type="button" onClick={() => { setOpen(false); onManage(trigger.current); }}>{mode === "food" ? "Chỉnh sửa món và tùy chọn" : "Quản lý sản phẩm"}</button>{mode !== "food" && <Link href={`/dashboard/menu/${product.id}/variants`} onClick={() => setOpen(false)}>Quản lý biến thể</Link>}<form action={setProductVisibility}><input type="hidden" name="product_id" value={product.id} /><input type="hidden" name="status" value={product.status === "active" ? "archived" : "active"} /><ProductVisibilityButton name={product.name} active={product.status === "active"} /></form></div>}</div>;
}

export default function ProductAdminList({
  storeId,
  categories,
  products,
  initialProductId,
  showLowStockThreshold,
  showSalePrice,
  mode,
}: {
  storeId: string;
  categories: CategoryOption[];
  products: ManagedProduct[];
  initialProductId?: string;
  showLowStockThreshold: boolean;
  showSalePrice: boolean;
  mode: MerchandiseMode;
}) {
  const [selectedId, setSelectedId] = useState(initialProductId);
  const selectedProduct = products.find(product => product.id === selectedId);
  const categoryNameById = new Map(categories.map((category) => [category.id, category.name]));
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const modalRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!selectedProduct) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelectedId(undefined);
        window.requestAnimationFrame(() => triggerRef.current?.focus());
        return;
      }
      if (event.key === "Tab") {
        const focusable = modalRef.current?.querySelectorAll<HTMLElement>("button, input, select, textarea, [href], [tabindex]:not([tabindex='-1'])");
        const enabled = Array.from(focusable ?? []).filter((element) => !element.hasAttribute("disabled"));
        if (!enabled.length) return;
        const first = enabled[0];
        const last = enabled[enabled.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selectedProduct]);

  function closeModal() {
    setSelectedId(undefined);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }

  return (
    <>
      <div className="product-card-grid">
        {products.map((product) => {
          const salePrice = product.sale_price_vnd;
          const onSale = salePrice != null;
          const unit = mode === "food" ? "phần" : "sản phẩm";
          const stockLabel = product.stock_quantity == null ? "Không giới hạn"
            : product.stock_quantity === 0 ? (mode === "food" ? "Hết món" : "Hết hàng") : `Còn ${product.stock_quantity} ${unit}`;
          return (
            <article className="product-admin-card" data-status={product.status} key={product.id}>
              <button
                className="product-admin-card-open"
                type="button"
                aria-haspopup="dialog"
                aria-expanded={selectedProduct?.id === product.id}
                aria-label={`Chỉnh sửa ${product.name}`}
                onClick={(event) => {
                  triggerRef.current = event.currentTarget;
                  setSelectedId(product.id);
                }}
              >
                <span className="product-admin-card-media" aria-hidden="true">
                  {product.image_url
                    ? <Image src={product.image_url} alt="" width={320} height={240} unoptimized onError={(event) => { event.currentTarget.hidden = true; }} />
                    : <span className="product-admin-card-placeholder">{mode === "food" ? "Chưa có ảnh món" : "Chưa có ảnh"}</span>}
                  <span className={`status-badge status-${product.status}`}>{product.status === "active" ? "Đang bán" : product.status === "draft" ? "Bản nháp" : "Đã ẩn"}</span>
                  {salePrice != null && <span className="product-admin-card-sale">−{Math.max(1, Math.round((1 - salePrice / product.price_vnd) * 100))}%</span>}
                </span>
                <span className="product-admin-card-body">
                  <small>{categoryNameById.get(product.category_id ?? "") ?? "Chưa phân loại"}</small>
                  <b>{product.name}</b>
                  <span className="product-admin-card-price">
                    <strong>{formatPrice(salePrice ?? product.price_vnd)}</strong>
                    {onSale && <s>{formatPrice(product.price_vnd)}</s>}
                  </span>
                  <span className={`product-admin-card-meta${product.stock_quantity === 0 ? " is-sold-out" : ""}`}>
                    {stockLabel}{product.optionGroups.length > 0 && ` · ${product.optionGroups.length} nhóm tùy chọn`}
                  </span>
                </span>
              </button>
              <ProductActions product={product} mode={mode} onManage={(trigger) => { triggerRef.current = trigger; setSelectedId(product.id); }} />
            </article>
          );
        })}
        {!products.length && <div className="empty-row">{mode === "food" ? "Thực đơn chưa có món. Chọn Thêm món để bắt đầu." : "Chưa có sản phẩm nào. Thêm sản phẩm đầu tiên ở biểu mẫu bên trên."}</div>}
      </div>

      {selectedProduct && (
        <div className="manage-product-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeModal();
        }}>
          <section ref={modalRef} className="manage-product-modal" role="dialog" aria-modal="true" aria-labelledby="manage-product-title">
            <header className="manage-product-modal-header">
              <div>
                <span className="dashboard-kicker">{mode === "food" ? "QUẢN LÝ THỰC ĐƠN" : "QUẢN LÝ SẢN PHẨM"}</span>
                <h2 id="manage-product-title">{selectedProduct.name}</h2>
                <p>{formatPrice(selectedProduct.sale_price_vnd ?? selectedProduct.price_vnd)}{selectedProduct.sale_price_vnd != null && ` (giá gốc ${formatPrice(selectedProduct.price_vnd)})`} · {selectedProduct.optionGroups.length} nhóm tùy chọn</p>
              </div>
              <button ref={closeButtonRef} className="dialog-close" type="button" onClick={closeModal} aria-label="Đóng cửa sổ quản lý sản phẩm">×</button>
            </header>
            <div className="manage-product-modal-content">
              <section className="dashboard-card manage-product-edit-card">
                <div className="dashboard-card-heading">
                  <div><span className="card-number">01</span><h3>{mode === "food" ? "Thông tin món" : "Thông tin sản phẩm"}</h3></div>
                  <p>{mode === "food" ? "Cập nhật giá, số phần và trạng thái phục vụ." : "Cập nhật tên, giá, tồn kho và trạng thái."}</p>
                </div>
                <ProductForm
                  mode={mode}
                  showLowStockThreshold={showLowStockThreshold}
                  showSalePrice={showSalePrice}
                  storeId={storeId}
                  categories={categories}
                  product={{
                    id: selectedProduct.id,
                    name: selectedProduct.name,
                    price_vnd: selectedProduct.price_vnd,
                    sale_price_vnd: selectedProduct.sale_price_vnd,
                    category_id: selectedProduct.category_id,
                    status: selectedProduct.status,
                    image_url: selectedProduct.image_url,
                    description: selectedProduct.description,
                    stock_quantity: selectedProduct.stock_quantity,
                    hasVariants: selectedProduct.hasVariants,
                    shipping_dimensions: selectedProduct.shipping_dimensions,
                    low_stock_threshold: selectedProduct.low_stock_threshold,
                  }}
                />
              </section>
              {/* Keyed by the group list so a saved new group clears the "add" form instead of keeping its fields. */}
              <ProductOptionsManager key={selectedProduct.optionGroups.map((group) => group.id).join()} mode={mode} productId={selectedProduct.id} groups={selectedProduct.optionGroups} />
              {mode !== "food" && <Link className="secondary-submit" href={`/dashboard/menu/${selectedProduct.id}/variants`}>Quản lý biến thể sản phẩm →</Link>}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
