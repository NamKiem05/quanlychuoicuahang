"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Toast from "@/components/ui/toast";
import MenuImporter from "./menu-importer";
import type { MenuImportSetup } from "./setup";
import "./menu-import.css";

/**
 * "Nhập thực đơn" on the menu page: the importer in a dialog. It is mounted only while the dialog is
 * open, so each opening starts afresh and closing drops the chosen photos. Saving adds the dishes as
 * drafts, refreshes the menu behind the dialog and closes it.
 */
export default function MenuImportDialog({ storeId, setup, existingCategories, openAtStart = false }: {
  storeId: string; setup: MenuImportSetup; existingCategories: string[]; openAtStart?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(0);

  function show() {
    setOpen(true);
    requestAnimationFrame(() => dialog.current?.showModal());
  }

  // Reached with ?import=1 (an old address, the sidebar, another page): open, then drop the parameter
  // through the router, so a later link with it opens the dialog again.
  useEffect(() => {
    if (!openAtStart) return;
    const frame = requestAnimationFrame(() => {
      show();
      const url = new URL(window.location.href);
      url.searchParams.delete("import");
      router.replace(url.pathname + url.search, { scroll: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [openAtStart, router]);

  const close = () => dialog.current?.close();
  return (
    <>
      <button type="button" className="products-import-link" onClick={show}>Nhập thực đơn</button>
      <dialog ref={dialog} className="mi-dialog" aria-labelledby="mi-dialog-title" onClose={() => setOpen(false)}>
        <header className="mi-dialog-head">
          <div>
            <h2 id="mi-dialog-title">Nhập thực đơn</h2>
            <p>Thêm nhiều món cùng lúc từ file Excel{setup.photos ? " hoặc ảnh chụp thực đơn" : ""}. Bạn kiểm tra từng món rồi mới thêm.</p>
          </div>
          <button type="button" className="mi-dialog-close" onClick={close} aria-label="Đóng">×</button>
        </header>
        <div className="mi-dialog-body">
          {setup.usageError && <p className="admin-error" role="alert">{setup.usageError === "migration"
            ? "Cần chạy migration 202612060011_ai_menu_import.sql trước khi nhập thực đơn."
            : "Chưa tải được số lượt đọc ảnh, tạm thời chỉ nhập được từ file Excel."}</p>}
          {setup.photosNeedPlan && <p className="mi-plan-note">Đọc thực đơn từ ảnh có ở Gói Nâng cao. <Link href="/merchant-plan">Xem gói dịch vụ</Link></p>}
          {open && <MenuImporter storeId={storeId} photos={setup.photos} existingCategories={existingCategories}
            onDone={() => { close(); setSaved((value) => value + 1); }} />}
        </div>
      </dialog>
      {saved > 0 && <Toast key={saved} variant="success"
        message="Đã thêm các món vào thực đơn ở trạng thái Nháp. Hãy thêm ảnh món, kiểm tra giá rồi bật bán." />}
    </>
  );
}
