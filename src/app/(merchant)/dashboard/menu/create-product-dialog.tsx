"use client";

import { useRef } from "react";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import type { MerchandiseMode } from "@/lib/merchandise-mode";
import ProductForm from "./product-form";

/** "Thêm món": the form stays mounted while the dialog is closed, so an unfinished dish is kept. */
export default function CreateProductDialog({ storeId, categories, brands, showLowStockThreshold, showSalePrice, mode }: {
  storeId: string; categories: { id: string; name: string }[]; brands: { id: string; name: string }[];
  showLowStockThreshold: boolean; showSalePrice: boolean; mode: MerchandiseMode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const label = mode === "food" ? "Thêm món" : "Thêm sản phẩm";
  return <>
    <button type="button" className="ui-btn ui-btn-primary" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}><SidebarIcon name="plus" />{label}</button>
    <dialog ref={dialog} className="ui-dialog dm-dialog" aria-labelledby="create-product-title" onMouseDown={closeOnBackdrop}>
      <DialogHead id="create-product-title" title={label} onClose={() => dialog.current?.close()} />
      <ProductForm mode={mode} storeId={storeId} categories={categories} brands={brands} showLowStockThreshold={showLowStockThreshold} showSalePrice={showSalePrice} />
    </dialog>
  </>;
}
