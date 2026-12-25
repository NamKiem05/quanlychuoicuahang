"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { formatBytes, maxInputBytes, prepareImageUpload, uploadTypes } from "@/lib/image-compress";

/**
 * Photo picker for dishes, categories and brand logos.
 * Picking a photo only shrinks it in the browser and shows a preview; nothing reaches Storage yet.
 * The shrunk file rides along with the form as "image_file" and the server action uploads it when the
 * form is saved (see resolveFormImage). "image_url" carries the current photo, or "" to remove it.
 */
export default function ProductImageField({
  initialUrl,
  onUploadingChange,
  kind = "product",
}: {
  /** Kept for the callers; the server works out the store folder itself. */
  storeId?: string;
  initialUrl: string;
  /** True while the browser is shrinking the photo (the form should wait). */
  onUploadingChange: (busy: boolean) => void;
  kind?: "product" | "category" | "brand";
}) {
  const imageLabel = kind === "brand" ? "Logo thương hiệu" : kind === "category" ? "Ảnh danh mục" : "Ảnh món";
  const saveLabel = kind === "brand" ? "lưu thương hiệu" : kind === "category" ? "lưu danh mục" : "lưu món";
  const picker = useRef<HTMLInputElement>(null);
  const payload = useRef<HTMLInputElement>(null);
  const [keptUrl, setKeptUrl] = useState(initialUrl);
  const [previewUrl, setPreviewUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);

  useEffect(() => () => {
    if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  function setBusyState(value: boolean) {
    setBusy(value);
    onUploadingChange(value);
  }

  function fail(text: string) {
    setMessage(text);
    setMessageIsError(true);
    if (picker.current) picker.current.value = "";
  }

  /** Puts the shrunk photo in the hidden file input that is posted with the form. */
  function attach(file: File | null) {
    if (!payload.current) return false;
    try {
      const transfer = new DataTransfer();
      if (file) transfer.items.add(file);
      payload.current.files = transfer.files;
      return true;
    } catch {
      payload.current.value = "";
      return false;
    }
  }

  async function choose(file: File) {
    if (!uploadTypes[file.type]) return fail("Chỉ nhận ảnh JPG, PNG hoặc WebP.");
    if (file.size > maxInputBytes) return fail("Ảnh cần nhỏ hơn 20 MB.");
    setMessage("Đang nén ảnh...");
    setMessageIsError(false);
    setBusyState(true);
    try {
      // A logo is shown small; dishes and categories up to a large card or a detail view.
      const upload = await prepareImageUpload(file, { maxSide: kind === "brand" ? 512 : 1200 });
      if (!upload) return fail("Ảnh quá lớn và trình duyệt chưa nén được. Hãy chọn ảnh nhỏ hơn 5 MB.");
      const shrunk = new File([upload.blob], `image.${upload.extension}`, { type: upload.type });
      if (!attach(shrunk)) return fail("Trình duyệt này chưa gửi được ảnh. Hãy cập nhật trình duyệt rồi thử lại.");
      setPreviewUrl(URL.createObjectURL(shrunk));
      const sizeNote = upload.compressed ? ` Đã nén từ ${formatBytes(file.size)} còn ${formatBytes(upload.blob.size)}.` : "";
      setMessage(`Ảnh sẽ được tải lên khi bạn bấm ${saveLabel}.${sizeNote}`);
      if (picker.current) picker.current.value = "";
    } catch {
      fail("Chưa đọc được ảnh này. Hãy chọn ảnh khác.");
    } finally {
      setBusyState(false);
    }
  }

  function clear() {
    attach(null);
    if (picker.current) picker.current.value = "";
    const hadSaved = Boolean(keptUrl);
    setKeptUrl("");
    setPreviewUrl("");
    setMessage(hadSaved ? `Ảnh sẽ được gỡ khi bạn bấm ${saveLabel}.` : "");
    setMessageIsError(false);
  }

  return (
    <div className="product-image-field">
      <input type="hidden" name="image_url" value={keptUrl} readOnly />
      <input ref={payload} type="file" name="image_file" hidden tabIndex={-1} aria-hidden="true" />
      <div className="product-image-preview">
        {previewUrl ? <Image src={previewUrl} alt={imageLabel} width={180} height={120} unoptimized /> : <span>{imageLabel}</span>}
      </div>
      <div className="product-image-controls">
        <label className="secondary-submit product-image-select">
          {busy ? "Đang nén ảnh..." : previewUrl ? "Chọn ảnh khác" : "Chọn ảnh từ thiết bị"}
          <input
            ref={picker}
            type="file"
            aria-label={imageLabel}
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void choose(file);
            }}
          />
        </label>
        {previewUrl && <button className="product-image-remove" type="button" disabled={busy} onClick={clear}>Bỏ ảnh</button>}
      </div>
      {message && <span className={"product-image-status" + (messageIsError ? " is-error" : "")} role="status">{message}</span>}
    </div>
  );
}
