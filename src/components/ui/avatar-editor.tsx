"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import AccountAvatar from "@/components/ui/account-avatar";
import "./avatar-editor.css";
import { maxInputBytes, prepareImageUpload, uploadTypes } from "@/lib/image-compress";
import { removeMyAvatar, uploadMyAvatar } from "@/lib/avatar/actions";

const maxSendBytes = 1024 * 1024;

/** The account's own avatar with "Đổi ảnh" / "Xóa ảnh" controls. Each person changes only their own picture. */
export default function AvatarEditor({ className, initial, url, hasUploaded, inline = false, menu }: {
  className?: string;
  initial: string;
  url: string | null;
  hasUploaded: boolean;
  /** Avatar on the left, buttons beside it (a row of the personal info card). */
  inline?: boolean;
  /** Menu rows instead of the avatar and pill buttons (admin account menu): icons and the row class come from the menu. */
  menu?: { className: string; changeIcon: React.ReactNode; removeIcon: React.ReactNode };
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  function finish(error?: string) {
    setBusy(false);
    if (input.current) input.current.value = "";
    if (error) {
      setMessage(error);
      setPreview(null);
      return;
    }
    setMessage("");
    startTransition(() => router.refresh());
  }

  async function choose(file: File | undefined) {
    if (!file) return;
    if (!uploadTypes[file.type]) return finish("Chỉ nhận ảnh JPG, PNG hoặc WebP.");
    if (file.size > maxInputBytes) return finish("Ảnh quá lớn (tối đa 20 MB).");
    setBusy(true);
    setMessage("");
    const prepared = await prepareImageUpload(file, { maxSide: 384, quality: 0.85 });
    if (!prepared || prepared.blob.size > maxSendBytes) return finish("Không xử lý được ảnh này. Vui lòng chọn ảnh khác.");
    setPreview(URL.createObjectURL(prepared.blob));
    const form = new FormData();
    form.set("file", new File([prepared.blob], `avatar.${prepared.extension}`, { type: prepared.type }));
    const result = await uploadMyAvatar(form).catch(() => ({ ok: false as const, error: "Không tải được ảnh lên. Vui lòng thử lại." }));
    finish(result.ok ? undefined : result.error);
  }

  async function remove() {
    setBusy(true);
    setMessage("");
    const result = await removeMyAvatar().catch(() => ({ ok: false as const, error: "Không xóa được ảnh. Vui lòng thử lại." }));
    setPreview(null);
    finish(result.ok ? undefined : result.error);
  }

  const picker = <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => choose(event.target.files?.[0])} />;
  if (menu) {
    return (
      <div className={menu.className} aria-busy={busy}>
        <button type="button" disabled={busy} onClick={() => input.current?.click()}>
          {menu.changeIcon}{busy ? "Đang lưu ảnh…" : hasUploaded ? "Đổi ảnh đại diện" : "Tải ảnh đại diện"}
        </button>
        {hasUploaded && !busy && <button type="button" className="is-danger" onClick={remove}>{menu.removeIcon}Xóa ảnh đại diện</button>}
        {picker}
        {message && <p className="avatar-editor-error is-menu" role="alert">{message}</p>}
      </div>
    );
  }

  return (
    <div className={`avatar-editor${inline ? " is-inline" : ""}`} aria-busy={busy}>
      <AccountAvatar className={className} initial={initial} url={preview ?? url} />
      <div className="avatar-editor-actions">
        <button type="button" className="avatar-editor-button" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Đang lưu…" : hasUploaded ? "Đổi ảnh" : "Tải ảnh lên"}
        </button>
        {hasUploaded && !busy && <button type="button" className="avatar-editor-button is-quiet" onClick={remove}>Xóa ảnh</button>}
      </div>
      {picker}
      {message && <p className="avatar-editor-error" role="alert">{message}</p>}
    </div>
  );
}
