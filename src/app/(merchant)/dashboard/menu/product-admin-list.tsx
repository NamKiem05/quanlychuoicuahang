"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import type { MerchandiseMode } from "@/lib/merchandise-mode";
import { setDishSoldOut, setProductVisibility } from "../actions";
import BulkActionsBar from "./bulk-actions-bar";
import ProductForm, { ProductDialogActions } from "./product-form";
import ProductOptionsManager, { type ProductOptionGroup } from "./product-options-manager";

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

/** One action of the ⋯ menu that posts a form. */
function MenuSubmit({ name, children }: { name: string; children: ReactNode }) {
  const { pending } = useFormStatus();
  return <button type="submit" aria-label={`${children}: ${name}`} disabled={pending}>{pending ? "Đang cập nhật…" : children}</button>;
}

function ProductActions({ product, mode, onManage }: { product: ManagedProduct; mode: MerchandiseMode; onManage: (trigger: HTMLButtonElement | null) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const active = product.status === "active";
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <div className="dm-actions" ref={root}>
    <button ref={trigger} type="button" className="ui-btn ui-btn-icon ui-btn-sm" aria-label={`Thao tác cho ${product.name}`} aria-expanded={open} onClick={() => setOpen(!open)}><SidebarIcon name="more" /></button>
    {open && <div className="dm-actions-menu">
      <button type="button" onClick={() => { setOpen(false); onManage(trigger.current); }}>{mode === "food" ? "Sửa món và tùy chọn" : "Quản lý sản phẩm"}</button>
      {mode !== "food" && <Link href={`/dashboard/menu/${product.id}/variants`} onClick={() => setOpen(false)}>Quản lý biến thể</Link>}
      <form action={setProductVisibility}>
        <input type="hidden" name="product_id" value={product.id} />
        <input type="hidden" name="status" value={active ? "archived" : "active"} />
        <MenuSubmit name={product.name}>{active ? "Tạm ngừng bán" : "Bật bán"}</MenuSubmit>
      </form>
      {mode === "food" && active && <form action={setDishSoldOut}>
        <input type="hidden" name="product_id" value={product.id} />
        <input type="hidden" name="sold_out" value={product.soldOutToday ? "no" : "yes"} />
        <input type="hidden" name="return_to" value="menu" />
        <MenuSubmit name={product.name}>{product.soldOutToday ? "Còn món, bán lại" : "Báo hết hôm nay"}</MenuSubmit>
      </form>}
    </div>}
  </div>;
}

/** Picture, category, name, price and stock of a dish card. A badge marks only what shoppers cannot order now. */
function ProductCardContent({ product, mode, categoryName }: { product: ManagedProduct; mode: MerchandiseMode; categoryName: string | undefined }) {
  const salePrice = product.sale_price_vnd;
  const soldOut = product.stock_quantity === 0 || Boolean(product.soldOutToday);
  const stockLabel = product.soldOutToday ? "Bán lại lúc 4 giờ sáng"
    : product.stock_quantity == null ? "Không giới hạn"
    : `Còn ${product.stock_quantity} ${mode === "food" ? "phần" : "sản phẩm"}`;
  return <>
    <span className="dm-card-media" aria-hidden="true">
      {product.image_url
        ? <Image src={product.image_url} alt="" width={320} height={240} unoptimized onError={(event) => { event.currentTarget.hidden = true; }} />
        : <span className="dm-card-noimage">Chưa có ảnh</span>}
    </span>
    <span className="dm-card-body">
      <small>{categoryName ?? "Chưa phân loại"}</small>
      <b>{product.name}</b>
      <span className="dm-card-price">
        <strong>{formatPrice(salePrice ?? product.price_vnd)}</strong>
        {salePrice != null && <><s>{formatPrice(product.price_vnd)}</s><span>−{Math.max(1, Math.round((1 - salePrice / product.price_vnd) * 100))}%</span></>}
      </span>
      <small>{stockLabel}{product.optionGroups.length > 0 && ` · ${product.optionGroups.length} nhóm tùy chọn`}</small>
      {(product.status !== "active" || soldOut) && <span className="dm-card-badges">
        {product.status !== "active" && <span className="ui-badge">{product.status === "draft" ? "Bản nháp" : "Đã ẩn"}</span>}
        {soldOut && <span className="ui-badge ui-badge-warning">{product.soldOutToday ? "Hết hôm nay" : mode === "food" ? "Hết món" : "Hết hàng"}</span>}
      </span>}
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
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const openId = selectedProduct?.id;
  useEffect(() => { if (openId && !dialogRef.current?.open) dialogRef.current?.showModal(); }, [openId]);

  function onDialogClosed() {
    setSelectedId(undefined);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }

  return (
    <>
      <div className="ui-card-head">
        <div>
          <h2>{mode === "food" ? "Danh sách món" : "Danh sách sản phẩm"}</h2>
          {products.length > 0 && <p>{selecting ? `Bấm vào ${noun} để chọn hoặc bỏ chọn.` : `Bấm vào ${noun} để sửa giá, ảnh, số lượng và tùy chọn.`}</p>}
        </div>
        {products.length > 0 && <button type="button" className="ui-btn ui-btn-sm" aria-pressed={selecting} onClick={() => selecting ? stopSelecting() : setSelecting(true)}>
          {selecting ? "Thôi chọn" : "Chọn nhiều"}
        </button>}
      </div>
      {products.length > 0 && <div className="dm-filters">
        <input className="ui-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={80} placeholder={`Tìm ${noun} theo tên…`} aria-label={`Tìm ${noun}`} />
        {categories.length > 0 && <select className="ui-select" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} aria-label="Lọc theo danh mục">
          <option value="">Tất cả danh mục ({products.length})</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name} ({countByCategory.get(category.id) ?? 0})</option>)}
          {countByCategory.has(uncategorized) && <option value={uncategorized}>Chưa phân loại ({countByCategory.get(uncategorized)})</option>}
        </select>}
        <div className="ui-segmented" role="group" aria-label="Lọc theo trạng thái">
          {statusFilters.map(([value, label]) => <button key={value} type="button" aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)}>
            {value === "sold-out" && mode !== "food" ? "Hết hàng" : label}
          </button>)}
        </div>
        {filtered && <p role="status">Đang hiện {visibleProducts.length}/{products.length} {noun} <button type="button" className="dm-link" onClick={resetFilters}>Xóa bộ lọc</button></p>}
      </div>}
      {selecting && <BulkActionsBar ids={chosenIds} noun={noun} categories={categories} visibleCount={visibleProducts.length}
        onSelectVisible={() => setChosen(new Set(visibleProducts.map((product) => product.id)))} onClear={() => setChosen(new Set())} onDone={stopSelecting} />}
      <div className="dm-grid">
        {visibleProducts.map((product) => (
            <article className={`dm-card${chosen.has(product.id) ? " is-chosen" : ""}`} data-status={product.status} key={product.id}>
              {selecting ? <button
                className="dm-card-open"
                type="button"
                aria-pressed={chosen.has(product.id)}
                aria-label={`Chọn ${product.name}`}
                onClick={() => toggleChosen(product.id)}
              >
                <span className="dm-mark" aria-hidden="true">{chosen.has(product.id) && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg>}</span>
                <ProductCardContent product={product} mode={mode} categoryName={categoryNameById.get(product.category_id ?? "")} />
              </button> : <button
                className="dm-card-open"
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
        {!products.length && <div className="ui-empty"><b>{mode === "food" ? "Thực đơn chưa có món" : "Chưa có sản phẩm nào"}</b>{mode === "food" ? "Chọn “Thêm món” để tạo từng món, hoặc “Nhập thực đơn” để thêm nhiều món một lần." : "Chọn “Thêm sản phẩm” ở đầu trang để bắt đầu."}</div>}
        {products.length > 0 && !visibleProducts.length && <div className="ui-empty"><b>Không có {noun} phù hợp</b>Thử từ khóa khác hoặc bỏ bớt bộ lọc.<button type="button" className="ui-btn ui-btn-sm" onClick={resetFilters}>Xóa bộ lọc</button></div>}
      </div>

      {selectedProduct && (
        <dialog ref={dialogRef} className="ui-dialog dm-dialog" aria-labelledby="manage-product-title" onClose={onDialogClosed} onMouseDown={closeOnBackdrop}>
          <DialogHead id="manage-product-title" title={selectedProduct.name} onClose={() => dialogRef.current?.close()}
            note={<>{formatPrice(selectedProduct.sale_price_vnd ?? selectedProduct.price_vnd)}{selectedProduct.sale_price_vnd != null && ` (giá gốc ${formatPrice(selectedProduct.price_vnd)})`} · {selectedProduct.optionGroups.length} nhóm tùy chọn</>} />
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
          {/* Keyed by the group list so a saved new group clears the "add" form instead of keeping its fields. */}
          <ProductOptionsManager key={selectedProduct.optionGroups.map((group) => group.id).join()} mode={mode} productId={selectedProduct.id} groups={selectedProduct.optionGroups} />
          <ProductDialogActions mode={mode} product={selectedProduct}>
            {mode !== "food" && <Link className="ui-btn" href={`/dashboard/menu/${selectedProduct.id}/variants`}>Quản lý biến thể</Link>}
          </ProductDialogActions>
        </dialog>
      )}
    </>
  );
}
