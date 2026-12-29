"use client";

import { useId, useRef } from "react";
import Link from "next/link";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import RowMenu from "../row-menu";
import { setStoreAppHidden, updateStoreStatus } from "../actions";
import { HideFromAppForm, hideFromAppNote } from "./app-visibility";

/** canManage: stores.manage (edit, approve, pause, lock); canDelete: full admins only. */
export default function StoreActions({ storeId, storeName, status, search, filterStatus, filterApp, appHidden, canManage, canDelete }: { storeId: string; storeName: string; status: string; search: string; filterStatus: string; filterApp: string; appHidden: boolean; canManage: boolean; canDelete: boolean }) {
  const hideDialog = useRef<HTMLDialogElement>(null);
  const hideTitle = useId();
  // The store and where the server action returns to (this list, same filters).
  const fields = <>
    <input type="hidden" name="store_id" value={storeId} />
    <input type="hidden" name="filter_q" value={search} />
    <input type="hidden" name="filter_status" value={filterStatus} />
    <input type="hidden" name="filter_app" value={filterApp} />
  </>;
  const [next, nextLabel] = status === "active" ? ["paused", "Tạm dừng"]
    : ["active", status === "draft" ? "Duyệt cửa hàng" : status === "suspended" ? "Mở khóa" : "Kích hoạt"];

  return <><RowMenu label={`Thao tác với ${storeName}`}>
    <Link href={`/admin/stores/${storeId}`}>Xem chi tiết</Link>
    {canManage && <Link href={`/admin/stores/${storeId}/edit`}>Chỉnh sửa</Link>}
    <Link href={`/admin/stores/${storeId}#dat-lai-mat-khau`}>Hướng dẫn đặt lại mật khẩu</Link>
    {(canManage || canDelete) && <hr />}
    {canManage && <form action={updateStoreStatus}>{fields}<button type="submit" name="status" value={next}>{nextLabel}</button></form>}
    {canManage && (appHidden
      ? <form action={setStoreAppHidden}>{fields}<button type="submit" name="hidden" value="false">Bỏ ẩn trên app</button></form>
      : <button type="button" onClick={() => hideDialog.current?.showModal()}>Ẩn khỏi app</button>)}
    {canManage && status !== "suspended" && <form action={updateStoreStatus}>{fields}
      <ConfirmSubmit name="status" value="suspended" className="is-danger" confirmLabel="Khóa cửa hàng" danger
        message={`Tạm khóa cửa hàng "${storeName}"? Khách không xem được trang bán hàng cho đến khi cửa hàng được mở khóa.`}>Tạm khóa</ConfirmSubmit>
    </form>}
    {canDelete && <Link className="is-danger" href={`/admin/stores/${storeId}/delete`}>Xóa cửa hàng</Link>}
  </RowMenu>
  {/* Outside the menu, which closes when the dialog opens. */}
  {canManage && !appHidden && <dialog ref={hideDialog} className="ui-dialog" aria-labelledby={hideTitle} onMouseDown={closeOnBackdrop} onSubmit={() => hideDialog.current?.close()}>
    <DialogHead id={hideTitle} title={`Ẩn ${storeName} khỏi app`} note={hideFromAppNote} onClose={() => hideDialog.current?.close()} />
    <HideFromAppForm>{fields}</HideFromAppForm>
  </dialog>}</>;
}
