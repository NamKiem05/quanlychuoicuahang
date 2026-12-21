"use client";

import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";

/** Only show sources the browser can load safely: http(s), same-origin paths, local blobs, inline images. */
export function previewableSrc(src: string | null | undefined): string | null {
  const value = src?.trim();
  if (!value) return null;
  if (/^(https?:\/\/|blob:|data:image\/)/i.test(value) || value.startsWith("/")) return value;
  return null;
}

type PreviewProps = {
  src: string | null | undefined;
  alt?: string;
  /** CSS aspect ratio of the frame, e.g. "16 / 9", "3 / 1", "1 / 1". */
  ratio?: string;
  /** "contain" for logos and icons, "cover" for photos and banners. */
  fit?: "cover" | "contain";
  /** Narrower frame for square images (logos, avatars). */
  square?: boolean;
  empty?: ReactNode;
};

/** A framed preview with loading, error and empty states. Click to see the image full size. */
export function ImagePreview({ src, alt = "", ratio = "16 / 9", fit = "cover", square, empty = "Chưa có ảnh" }: PreviewProps) {
  const url = previewableSrc(src);
  const invalid = Boolean(src?.trim()) && !url;
  const [state, setState] = useState<{ url: string | null; status: "loading" | "ready" | "error" }>({ url, status: "loading" });
  const status = state.url === url ? state.status : "loading";
  const dialog = useRef<HTMLDialogElement>(null);
  const style = { "--ui-image-ratio": ratio } as CSSProperties;

  return <>
    <div className="ui-image-frame" style={style} data-fit={fit} data-shape={square ? "square" : undefined} aria-busy={url && status === "loading" ? true : undefined}>
      {url && status !== "error" ? <>
        {/* eslint-disable-next-line @next/next/no-img-element -- Previews show any https link or a local file, which next/image cannot load without allow-listing each host. */}
        <img src={url} alt={alt} referrerPolicy="no-referrer" hidden={status !== "ready"}
          onLoad={() => setState({ url, status: "ready" })} onError={() => setState({ url, status: "error" })} />
        {status === "loading" ? <span className="ui-image-state">Đang tải ảnh…</span> : null}
        {status === "ready" ? <button type="button" className="ui-image-zoom" aria-label="Xem ảnh cỡ lớn" onClick={() => dialog.current?.showModal()} /> : null}
      </> : <span className="ui-image-state" data-tone={invalid || status === "error" ? "error" : undefined}>
        {invalid ? "Link ảnh không hợp lệ" : url ? "Không tải được ảnh. Kiểm tra lại link." : empty}
      </span>}
    </div>
    {url && status === "ready" ? <dialog ref={dialog} className="ui-image-dialog" aria-label="Xem ảnh" onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <header><span>Xem ảnh</span><button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => dialog.current?.close()}>Đóng</button></header>
      {/* eslint-disable-next-line @next/next/no-img-element -- Same source as the preview above. */}
      <img src={url} alt={alt} referrerPolicy="no-referrer" />
    </dialog> : null}
  </>;
}

type FieldProps = {
  label: ReactNode;
  hint?: ReactNode;
  /** Name of the file input sent to the server action. Omit for link-only fields. */
  fileName?: string;
  /** Name of the link input. Omit for upload-only fields. */
  urlName?: string;
  /** Name of a checkbox the server reads as "remove the current image" (upload-only fields). */
  removeName?: string;
  /** The image saved now. */
  defaultUrl?: string | null;
  accept?: string;
  maxBytes?: number;
  urlPlaceholder?: string;
  urlLabel?: string;
  urlMaxLength?: number;
  ratio?: string;
  fit?: "cover" | "contain";
  square?: boolean;
  className?: string;
  /** Told the image shown now (a chosen file, the link or the saved image), for a live preview elsewhere. */
  onPreviewChange?: (src: string | null) => void;
  /** Lets a parent remove the image (or undo that) from outside the field, e.g. from a collapsed row. */
  handle?: Ref<ImageFieldHandle>;
  /** Told whether the saved image is marked to be removed on save. */
  onRemovedChange?: (removed: boolean) => void;
};

export type ImageFieldHandle = { remove: () => void; undo: () => void };

const DEFAULT_ACCEPT = "image/png,image/jpeg,image/webp";

/**
 * An image input for plain server-action forms: shows the saved image, a chosen file or a pasted
 * link before saving, and lets the user change, remove or enlarge it. Field names are unchanged,
 * so the server reads the same form data as before.
 */
export function ImageField({ label, hint, fileName, urlName, removeName, defaultUrl, accept = DEFAULT_ACCEPT, maxBytes = 3 * 1024 * 1024,
  urlPlaceholder = "https://…", urlLabel = "Hoặc dán link ảnh (https://)", urlMaxLength = 1000, ratio, fit, square, className, onPreviewChange, handle, onRemovedChange }: FieldProps) {
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(defaultUrl ?? "");
  const [file, setFile] = useState<{ name: string; src: string } | null>(null);
  const [removed, setRemoved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const clearFile = useCallback(() => {
    if (fileInput.current) fileInput.current.value = "";
    setFile(previous => { if (previous) URL.revokeObjectURL(previous.src); return null; });
  }, []);

  // Free the object URL when the field goes away.
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.src); }, [file]);

  // Follow form.reset() (forms reset themselves after a successful save).
  useEffect(() => {
    const form = fileInput.current?.form ?? document.getElementById(`${id}-url`)?.closest("form");
    if (!form) return;
    const reset = () => { clearFile(); setUrl(defaultUrl ?? ""); setRemoved(false); setProblem(null); };
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [clearFile, defaultUrl, id]);

  const pick = (input: HTMLInputElement) => {
    const chosen = input.files?.[0];
    setProblem(null);
    if (!chosen) { clearFile(); return; }
    const types = accept.split(",").map(type => type.trim().toLowerCase());
    const extension = `.${chosen.name.split(".").pop()?.toLowerCase() ?? ""}`;
    if (!types.includes(chosen.type.toLowerCase()) && !types.includes(extension)) {
      input.value = "";
      setProblem("Định dạng ảnh không được hỗ trợ.");
      return;
    }
    if (chosen.size > maxBytes) {
      input.value = "";
      setProblem(`Ảnh nặng ${(chosen.size / 1024 / 1024).toFixed(1)} MB, vượt giới hạn ${Math.round(maxBytes / 1024 / 1024)} MB.`);
      return;
    }
    setFile(previous => { if (previous) URL.revokeObjectURL(previous.src); return { name: chosen.name, src: URL.createObjectURL(chosen) }; });
    setRemoved(false);
  };

  const saved = removed ? null : urlName ? url : defaultUrl;
  const shown = file?.src ?? saved ?? null;
  useEffect(() => { onPreviewChange?.(previewableSrc(shown)); }, [onPreviewChange, shown]);
  const canRemove = Boolean(file || (urlName ? url : removeName && defaultUrl && !removed));
  const remove = () => {
    clearFile();
    setProblem(null);
    if (urlName) setUrl("");
    else if (removeName && defaultUrl) setRemoved(true);
  };
  useImperativeHandle(handle, () => ({ remove, undo: () => setRemoved(false) }));
  useEffect(() => { onRemovedChange?.(removed); }, [onRemovedChange, removed]);

  return <div className={["ui-image", className].filter(Boolean).join(" ")}>
    <span className="ui-image-label" id={`${id}-label`}>{label}</span>
    <div className="ui-image-body">
      <ImagePreview src={shown} ratio={ratio} fit={fit} square={square} empty={removed ? "Ảnh sẽ được gỡ khi lưu" : undefined} />
      <div className="ui-image-controls">
        {fileName ? <div className="ui-image-actions">
          <button type="button" className="ui-btn ui-btn-sm" aria-describedby={`${id}-label`} onClick={() => fileInput.current?.click()}>{shown ? "Đổi ảnh" : "Tải ảnh lên"}</button>
          <input ref={fileInput} className="ui-image-file" style={{ display: "none" }} type="file" name={fileName} accept={accept} tabIndex={-1} aria-hidden="true" onChange={event => pick(event.currentTarget)} />
          {canRemove ? <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={remove}>{file && (urlName ? url : defaultUrl && !removed) ? "Bỏ ảnh vừa chọn" : "Xóa ảnh"}</button> : null}
          {removed ? <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => setRemoved(false)}>Hoàn tác</button> : null}
        </div> : null}
        {file ? <span className="ui-hint">Đã chọn: {file.name}</span> : null}
        {urlName ? <label className="ui-field">
          <span className="ui-hint">{urlLabel}</span>
          <span style={{ display: "flex", gap: 8 }}>
            <input id={`${id}-url`} className="ui-input" name={urlName} type="url" pattern="https://.+" maxLength={urlMaxLength} value={url} placeholder={urlPlaceholder}
              onChange={event => { setUrl(event.currentTarget.value); setRemoved(false); }} />
            {!fileName && url ? <button type="button" className="ui-btn ui-btn-ghost" onClick={remove}>Xóa</button> : null}
          </span>
        </label> : null}
        {removeName && removed ? <input type="hidden" name={removeName} value="on" /> : null}
        {hint ? <span className="ui-hint">{hint}</span> : null}
        {problem ? <span className="ui-error" role="alert">{problem}</span> : null}
        {file && urlName && url ? <span className="ui-hint">Ảnh tải lên sẽ được dùng thay cho link.</span> : null}
      </div>
    </div>
  </div>;
}
