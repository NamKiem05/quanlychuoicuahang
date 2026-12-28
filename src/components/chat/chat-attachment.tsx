"use client";

import Image from "next/image";
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import SidebarIcon from "@/components/ui/sidebar-icon";
import "./chat-attachment.css";

export type ChatAttachmentMessage = { id: string; store_id: string; sender_id: string | null; sender_role: "merchant" | "admin"; body: string; created_at: string; attachment_path?: string | null; attachment_name?: string | null };
const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf", "text/plain"];
const IMAGE_NAME = /\.(jpe?g|png|webp)$/i;
/** Signed links for previews last an hour; the private bucket never exposes public URLs. */
const PREVIEW_SECONDS = 3600;

export function ChatAttachment({ path, name }: { path: string; name: string }) {
  const supabase = useMemo(() => createClient(), []);
  const isImage = IMAGE_NAME.test(name);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isImage) return;
    let disposed = false;
    void supabase.storage.from("store-chat-files").createSignedUrl(path, PREVIEW_SECONDS).then((result) => {
      if (disposed) return;
      if (result.data?.signedUrl && !result.error) setPreviewUrl(result.data.signedUrl);
      else setPreviewFailed(true);
    });
    return () => { disposed = true; };
  }, [isImage, path, supabase]);

  async function download() {
    setError("");
    const result = await supabase.storage.from("store-chat-files").createSignedUrl(path, 60, { download: name });
    if (!result.data?.signedUrl || result.error) { setError("Không tải được tệp."); return; }
    const link = document.createElement("a");
    link.href = result.data.signedUrl;
    link.rel = "noopener noreferrer";
    link.click();
  }

  if (isImage && !previewFailed) {
    return <div className="chat-image">
      {previewUrl
        ? <a href={previewUrl} target="_blank" rel="noopener noreferrer" title="Xem ảnh lớn">
            <Image src={previewUrl} alt={name} width={480} height={360} unoptimized onError={() => setPreviewFailed(true)} />
          </a>
        : <span className="chat-image-loading" role="status">Đang tải ảnh…</span>}
    </div>;
  }
  return <div className="chat-file-link"><button type="button" onClick={() => void download()}><span>{name}</span><SidebarIcon name="download" /></button>{error && <small role="alert">{error}</small>}</div>;
}

export function ChatFileUpload({ storeId, onSent }: { storeId: string; onSent: (message: ChatAttachmentMessage) => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file || busy) return;
    const name = file.name.replace(/[\x00-\x1f\x7f/\\]/g, "").slice(0, 150).trim();
    if (!name || !allowed.includes(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) { setError("Chọn ảnh JPEG, PNG, WebP, PDF hoặc văn bản tối đa 5 MB."); return; }
    setBusy(true); setError("");
    if (!globalThis.crypto?.randomUUID) { setError("Trình duyệt không hỗ trợ tạo mã tải tệp an toàn."); setBusy(false); return; }
    const path = `${storeId}/${crypto.randomUUID()}`;
    try {
      // Step 1: put the file in the private bucket (storage RLS checks the store folder).
      const sent = await supabase.storage.from("store-chat-files").upload(path, file, { contentType: file.type, upsert: false });
      if (sent.error) {
        console.error("Chat file upload failed", sent.error.message);
        setError("Không tải được tệp lên kho lưu trữ. Kho tệp chat có thể chưa được tạo hoặc chưa cấp quyền.");
        return;
      }
      // Step 2: record the chat message that points at the file.
      const result = await supabase.rpc("send_store_chat_attachment", { target_store: storeId, path, filename: name });
      if (result.error || !result.data) {
        console.error("Chat attachment message failed", result.error?.message);
        await supabase.storage.from("store-chat-files").remove([path]);
        setError("Đã tải tệp lên nhưng chưa lưu được tin nhắn. Hàm gửi tệp trong cơ sở dữ liệu có thể chưa được cập nhật.");
        return;
      }
      onSent(result.data as ChatAttachmentMessage);
    } catch (cause) {
      console.error("Chat file send failed", cause);
      setError("Không gửi được tệp. Hãy kiểm tra kết nối mạng rồi thử lại.");
    }
    finally { setBusy(false); }
  }
  return <div className="chat-file-upload"><label title="Gửi ảnh (JPEG, PNG, WebP) hoặc tệp PDF, văn bản tối đa 5 MB">{busy ? "Đang gửi…" : <><SidebarIcon name="image" />Ảnh hoặc tệp</>}<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain" disabled={busy} onChange={(event) => void upload(event)} /></label>{error && <small role="alert">{error}</small>}</div>;
}
