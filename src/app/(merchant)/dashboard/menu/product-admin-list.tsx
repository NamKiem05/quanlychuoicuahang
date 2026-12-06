"use client";
import Link from "next/link";
import "./product-variants-link.css";
import "./manage-product-modal.css";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { setDishSoldOut, setProductVisibility } from "../actions";
import BulkActionsBar from "./bulk-actions-bar";
import ProductForm from "./product-form";
import ProductOptionsManager, { type ProductOptionGroup } from "./product-options-manager";
import type { MerchandiseMode } from "@/lib/merchandise-mode";

const formatPrice = (price: number) => `${price.toLocaleString("vi-VN")}₫`;
/** Lower-case and without Vietnamese accents, so "bun bo" finds "Bún Bò". */
const normalizeSearch = (value: string) => value.toLocaleLowerCase("vi-VN").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/g, "d");
const uncategorized = "__none";
const statusFilters = [["", "Tất cả"], ["active", "Đang bán"], ["archived", "Đã ẩn"], ["draft", "Bản nháp"], ["sold-out", "Hết món"]] as const;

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
  /** The kitchen marked it sold out for today (products.sold_out_until, until 04:00). */
  soldOutToday?: boolean;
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

function SoldOutTodayButton({ name, soldOut }: { name: string; soldOut: boolean }) {
  const { pending } = useFormStatus();
  const label = soldOut ? "Còn món, bán lại" : "Báo hết hôm nay";
  return (
    <button type="submit" className="product-visibility-button"
      aria-label={pending ? `Đang cập nhật món ${name}` : `${label}: ${name}`} disabled={pending}>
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
  return <div className="product-actions" ref={root}><button ref={trigger} type="button" className="product-actions-trigger" aria-label={`Thao tác cho ${product.name}`} aria-expanded={open} onClick={() => setOpen(!open)}>⋯</button>{open && <div className="product-actions-menu"><button type="button" onClick={() => { setOpen(false); onManage(trigger.current); }}>{mode === "food" ? "Chỉnh sửa món và tùy chọn" : "Quản lý sản phẩm"}</button>{mode !== "food" && <Link href={`/dashboard/menu/${product.id}/variants`} onClick={() => setOpen(false)}>Quản lý biến thể</Link>}<form action={setProductVisibility}><input type="hidden" name="product_id" value={product.id} /><input type="hidden" name="status" value={product.status === "active" ? "archived" : "active"} /><ProductVisibilityButton name={product.name} active={product.status === "active"} /></form>{mode === "food" && product.status === "active" && <form action={setDishSoldOut}><input type="hidden" name="product_id" value={product.id} /><input type="hidden" name="sold_out" value={product.soldOutToday ? "no" : "yes"} /><input type="hidden" name="return_to" value="menu" /><SoldOutTodayButton name={product.name} soldOut={Boolean(product.soldOutToday)} /></form>}</div>}</div>;
}

/** Picture, badges, category, name, price and stock of a dish card (shared by the edit and the choose modes). */
function ProductCardContent({ product, mode, categoryName }: { product: ManagedProduct; mode: MerchandiseMode; categoryName: string | undefined }) {
  const salePrice = product.sale_price_vnd;
  const unit = mode === "food" ? "phần" : "sản phẩm";
  const soldOut = product.stock_quantity === 0 || Boolean(product.soldOutToday);
  const stockLabel = product.soldOutToday ? "Hết hôm nay, tự bán lại lúc 4 giờ sáng"
    : product.stock_quantity == null ? "Không giới hạn"
    : product.stock_quantity === 0 ? (mode === "food" ? "Hết món" : "Hết hàng") : `Còn ${product.stock_quantity} ${unit}`;
  return <>
    <span className="product-admin-card-media" aria-hidden="true">
      {product.image_url
        ? <Image src={product.image_url} alt="" width={320} height={240} unoptimized onError={(event) => { event.currentTarget.hidden = true; }} />
        : <span className="product-admin-card-placeholder">{mode === "food" ? "Chưa có ảnh món" : "Chưa có ảnh"}</span>}
      <span className={`status-badge status-${product.status}`}>{product.status === "active" ? "Đang bán" : product.status === "draft" ? "Bản nháp" : "Đã ẩn"}</span>
      {salePrice != null && <span className="product-admin-card-sale">−{Math.max(1, Math.round((1 - salePrice / product.price_vnd) * 100))}%</span>}
      {soldOut && <span className="product-admin-card-soldout">{product.soldOutToday ? "Hết hôm nay" : mode === "food" ? "Hết món" : "Hết hàng"}</span>}
    </span>
    <span className="product-admin-card-body">
      <small>{categoryName ?? "Chưa phân loại"}</small>
      <b>{product.name}</b>
      <span className="product-admin-card-price">
        <strong>{formatPrice(salePrice ?? product.price_vnd)}</strong>
        {salePrice != null && <s>{formatPrice(product.price_vnd)}</s>}
      </span>
      <span className={`product-admin-card-meta${soldOut ? " is-sold-out" : ""}`}>
        {stockLabel}{product.optionGroups.length > 0 && ` · ${product.optionGroups.length} nhóm tùy chọn`}
      </span>
    </span>
  </>;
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
  // Filters run in the browser: every product of the store is already on the page.
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const countByCategory = new Map<string, number>();
  for (const product of products) {
    const key = product.category_id && categoryNameById.has(product.category_id) ? product.category_id : uncategorized;
    countByCategory.set(key, (countByCategory.get(key) ?? 0) + 1);
  }
  const needle = normalizeSearch(search.trim());
  const visibleProducts = products.filter((product) => {
    const category = product.category_id && categoryNameById.has(product.category_id) ? product.category_id : uncategorized;
    if (categoryFilter && category !== categoryFilter) return false;
    // "Hết món": no stock left, or the kitchen marked it sold out for today.
    if (statusFilter === "sold-out" ? !(product.stock_quantity === 0 || product.soldOutToday) : statusFilter && product.status !== statusFilter) return false;
    return !needle || normalizeSearch(product.name).includes(needle);
  });
  const filtered = Boolean(needle || categoryFilter || statusFilter);
  const resetFilters = () => { setSearch(""); setCategoryFilter(""); setStatusFilter(""); };
  const noun = mode === "food" ? "món" : "sản phẩm";
  // Choosing several dishes: only those still shown by the filters count, so an action never touches hidden ones.
  const [selecting, setSelecting] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [listedProducts, setListedProducts] = useState(products);
  if (listedProducts !== products) {
    // New list from the server (after an action): start the selection again.
    setListedProducts(products);
    setChosen(new Set());
  }
  const chosenIds = visibleProducts.filter((product) => chosen.has(product.id)).map((product) => product.id);
  const toggleChosen = (id: string) => setChosen((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const stopSelecting = () => { setSelecting(false); setChosen(new Set()); };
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
      {products.length > 0 && <div className="products-toolbar">
        <div className="products-toolbar-row">
          <label className="products-search">
            <span aria-hidden="true">⌕</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={80} placeholder={mode === "food" ? "Tìm món theo tên…" : "Tìm sản phẩm theo tên…"} aria-label={`Tìm ${noun}`} />
          </label>
          <div className="products-status-filter" role="group" aria-label="Lọc theo trạng thái">
            {statusFilters.map(([value, label]) => <button key={value} type="button" aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)}>
              {value === "sold-out" && mode !== "food" ? "Hết hàng" : label}
            </button>)}
          </div>
          <button type="button" className="products-select-toggle" aria-pressed={selecting} onClick={() => selecting ? stopSelecting() : setSelecting(true)}>
            {selecting ? "Thôi chọn" : "Chọn nhiều"}
          </button>
        </div>
        {categories.length > 0 && <div className="products-category-chips" role="group" aria-label="Lọc theo danh mục">
          <button type="button" aria-pressed={!categoryFilter} onClick={() => setCategoryFilter("")}>Tất cả <span>{products.length}</span></button>
          {categories.map((category) => <button key={category.id} type="button" aria-pressed={categoryFilter === category.id} onClick={() => setCategoryFilter(category.id)}>
            {category.name} <span>{countByCategory.get(category.id) ?? 0}</span>
          </button>)}
          {countByCategory.has(uncategorized) && <button type="button" aria-pressed={categoryFilter === uncategorized} onClick={() => setCategoryFilter(uncategorized)}>Chưa phân loại <span>{countByCategory.get(uncategorized)}</span></button>}
        </div>}
        {filtered && <p className="products-filter-summary" role="status">Đang hiện {visibleProducts.length}/{products.length} {noun} · <button type="button" onClick={resetFilters}>Xóa bộ lọc</button></p>}
      </div>}
      {selecting && <BulkActionsBar ids={chosenIds} noun={noun} categories={categories} visibleCount={visibleProducts.length}
        onSelectVisible={() => setChosen(new Set(visibleProducts.map((product) => product.id)))} onClear={() => setChosen(new Set())} onDone={stopSelecting} />}
      <div className="product-card-grid">
        {visibleProducts.map((product) => (
            <article className={`product-admin-card${selecting ? " is-selecting" : ""}${chosen.has(product.id) ? " is-chosen" : ""}`} data-status={product.status} key={product.id}>
              {selecting ? <button
                className="product-admin-card-open"
                type="button"
                aria-pressed={chosen.has(product.id)}
                aria-label={`Chọn ${product.name}`}
                onClick={() => toggleChosen(product.id)}
              >
                <span className="product-select-mark" aria-hidden="true">{chosen.has(product.id) ? "✓" : ""}</span>
                <ProductCardContent product={product} mode={mode} categoryName={categoryNameById.get(product.category_id ?? "")} />
              </button> : <button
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
                <ProductCardContent product={product} mode={mode} categoryName={categoryNameById.get(product.category_id ?? "")} />
              </button>}
              {!selecting && <ProductActions product={product} mode={mode} onManage={(trigger) => { triggerRef.current = trigger; setSelectedId(product.id); }} />}
            </article>
        ))}
        {!products.length && <div className="products-empty"><span aria-hidden="true">🍽</span><b>{mode === "food" ? "Thực đơn chưa có món" : "Chưa có sản phẩm nào"}</b><p>{mode === "food" ? "Chọn “Thêm món” ở đầu trang để tạo món đầu tiên." : "Chọn “Thêm sản phẩm” ở đầu trang để bắt đầu."}</p></div>}
        {products.length > 0 && !visibleProducts.length && <div className="products-empty"><span aria-hidden="true">⌕</span><b>Không có {noun} phù hợp</b><p>Thử từ khóa khác hoặc bỏ bớt bộ lọc.</p><button type="button" onClick={resetFilters}>Xóa bộ lọc</button></div>}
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
