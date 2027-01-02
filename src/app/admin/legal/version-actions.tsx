"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Toast from "@/components/ui/toast";
import type { ToastVariant } from "@/lib/toast";
import RowMenu from "../row-menu";
import { notifyLegalVersion, restoreLegalVersion } from "./actions";
import ConfirmDialog from "./confirm-dialog";

/** Menu of a version: download it as a PDF, compare it, copy it into a new draft, or notify stores about it. */
export default function VersionActions({ documentId, versionId, versionNumber, pdfHref, compareHref, editorPath, canRestore, canNotify }: {
  documentId: string;
  versionId: string;
  /** null for the draft, which can only be downloaded and compared. */
  versionNumber: number | null;
  pdfHref: string;
  compareHref: string | null;
  editorPath: string;
  canRestore: boolean;
  canNotify: boolean;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState<null | "restore" | "notify">(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ key: number; message: string; variant: ToastVariant } | null>(null);

  async function run() {
    setBusy(true);
    const result = confirm === "restore"
      ? await restoreLegalVersion({ documentId, versionId })
      : await notifyLegalVersion({ documentId, versionId });
    setBusy(false);
    const action = confirm;
    setConfirm(null);
    if (!result.ok) { setToast({ key: Date.now(), message: result.error, variant: "error" }); return; }
    if (action === "restore") router.push(editorPath);
    else { setToast({ key: Date.now(), message: "Đã gửi thông báo tới các cửa hàng.", variant: "success" }); router.refresh(); }
  }

  return (
    <>
      {toast && <Toast key={toast.key} message={toast.message} variant={toast.variant} />}
      <RowMenu label={versionNumber ? `Thao tác khác với phiên bản ${versionNumber}` : "Thao tác khác với bản nháp"}>
        <a href={pdfHref}>Xuất PDF</a>
        {compareHref && <Link href={compareHref}>So sánh với bản hiện hành</Link>}
        {canRestore && <button type="button" onClick={() => setConfirm("restore")}>Khôi phục thành bản nháp</button>}
        {canNotify && <button type="button" onClick={() => setConfirm("notify")}>Gửi thông báo</button>}
      </RowMenu>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "restore" ? `Khôi phục phiên bản ${versionNumber}?` : `Thông báo phiên bản ${versionNumber}?`}
        description={confirm === "restore"
          ? <>Nội dung phiên bản {versionNumber} được chép thành <b>bản nháp mới</b> để bạn chỉnh sửa và xuất bản lại. Phiên bản gốc không thay đổi.</>
          : <>Tất cả cửa hàng nhận thông báo trong trang quản lý về phiên bản này. Mỗi phiên bản chỉ gửi được một lần.</>}
        confirmLabel={confirm === "restore" ? "Tạo bản nháp" : "Gửi thông báo"}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void run()}
      />
    </>
  );
}
