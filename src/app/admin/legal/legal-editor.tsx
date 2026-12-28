"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import type { ToastVariant } from "@/lib/toast";
import { legalSectionId, validateLegalContent, type LegalContent, type LegalDoc } from "@/lib/legal/content";
import { LegalRichText } from "@/lib/legal/render";
import { discardLegalDraft, publishLegalDraft, saveLegalDraft } from "./actions";
import ConfirmDialog from "./confirm-dialog";
import RichTextField, { type LegalInternalLink } from "./rich-text-field";

type EditableSection = { key: string; id: string; idLocked: boolean; title: string; body: LegalDoc };

const emptyDoc = (): LegalDoc => ({ type: "doc", content: [{ type: "paragraph" }] });
let nextKey = 0;
const newKey = () => `s${(nextKey += 1)}`;

function toContent(intro: LegalDoc | null, sections: EditableSection[]): LegalContent {
  const content: LegalContent = { sections: sections.map(({ id, title, body }) => ({ id, title: title.trim(), body })) };
  if (intro) content.intro = intro;
  return content;
}

/** "2026-12-01T09:30" in the admin's own time zone, for <input type="datetime-local">. */
function localInputValue(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function LegalEditor(props: {
  documentId: string;
  documentLabel: string;
  detailPath: string;
  requiresAcceptance: boolean;
  draft: { versionId: string; updatedAt: string } | null;
  initialTitle: string;
  initialContent: LegalContent;
  basedOn: string;
  nextVersionNumber: number;
  latestEffectiveAt: string | null;
  internalLinks: LegalInternalLink[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState(props.initialTitle);
  const [intro, setIntro] = useState<LegalDoc | null>(props.initialContent.intro ?? null);
  const [sections, setSections] = useState<EditableSection[]>(() => props.initialContent.sections.map((section) => ({
    key: newKey(), id: section.id, idLocked: true, title: section.title, body: section.body,
  })));
  const [draft, setDraft] = useState(props.draft);
  const [saved, setSaved] = useState(() => JSON.stringify({ title: props.initialTitle, content: toContent(props.initialContent.intro ?? null, sections) }));
  const [busy, setBusy] = useState<null | "save" | "publish" | "discard">(null);
  const [preview, setPreview] = useState(false);
  const [toast, setToast] = useState<{ key: number; message: string; variant: ToastVariant } | null>(null);
  const [dialog, setDialog] = useState<null | "publish" | "discard" | { removeKey: string }>(null);

  const content = useMemo(() => toContent(intro, sections), [intro, sections]);
  const snapshot = useMemo(() => JSON.stringify({ title, content }), [title, content]);
  const dirty = snapshot !== saved || !draft;
  const notify = useCallback((message: string, variant: ToastVariant = "success") => setToast({ key: Date.now(), message, variant }), []);

  const sectionLinks = useMemo<LegalInternalLink[]>(() => [
    ...sections.filter((section) => section.title.trim()).map((section) => ({ label: `Mục: ${section.title.trim()}`, href: `#${section.id}` })),
    ...props.internalLinks,
  ], [sections, props.internalLinks]);

  const save = useCallback(async () => {
    const checked = validateLegalContent(content);
    if (!checked.ok) { notify(checked.error, "error"); return null; }
    if (title.trim().length < 3) { notify("Tiêu đề văn bản cần ít nhất 3 ký tự.", "error"); return null; }
    setBusy("save");
    const result = await saveLegalDraft({ documentId: props.documentId, title, content: checked.content, expectedUpdatedAt: draft?.updatedAt ?? null });
    setBusy(null);
    if (!result.ok) { notify(result.error, "error"); return null; }
    const next = { versionId: result.versionId, updatedAt: result.updatedAt };
    setDraft(next);
    setSaved(snapshot);
    notify("Đã lưu bản nháp.");
    return next;
  }, [content, title, draft, props.documentId, snapshot, notify]);

  // Unsaved changes: warn before leaving, and Ctrl/Cmd+S saves.
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => { if (snapshot !== saved) event.preventDefault(); };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [snapshot, saved]);
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; }, [save]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void saveRef.current(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function updateSection(key: string, change: Partial<EditableSection>) {
    setSections((current) => current.map((section) => {
      if (section.key !== key) return section;
      const next = { ...section, ...change };
      // A new section's anchor follows its title until someone edits the anchor itself.
      if (change.title !== undefined && !section.idLocked) {
        next.id = legalSectionId(change.title, current.filter((other) => other.key !== key).map((other) => other.id));
      }
      return next;
    }));
  }

  function addSection(afterIndex: number) {
    setSections((current) => {
      const id = legalSectionId("muc moi", current.map((section) => section.id));
      const copy = [...current];
      copy.splice(afterIndex + 1, 0, { key: newKey(), id, idLocked: false, title: "", body: emptyDoc() });
      return copy;
    });
  }

  function moveSection(index: number, step: -1 | 1) {
    setSections((current) => {
      const target = index + step;
      if (target < 0 || target >= current.length) return current;
      const copy = [...current];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  }

  async function openPublish() {
    if (snapshot !== saved || !draft) {
      const result = await save();
      if (!result) return;
    }
    setDialog("publish");
  }

  async function discard() {
    if (!draft) return;
    setBusy("discard");
    const result = await discardLegalDraft({ documentId: props.documentId, expectedUpdatedAt: draft.updatedAt });
    setBusy(null);
    // Closed in both cases: an open dialog hides the message, and blocks the next page.
    setDialog(null);
    if (!result.ok) { notify(result.error, "error"); return; }
    setSaved(snapshot);
    router.push(`${props.detailPath}?message=draft-discarded`);
  }

  return (
    <div className="la-editor">
      {toast && <Toast key={toast.key} message={toast.message} variant={toast.variant} />}

      <div className="la-editor-bar">
        <div className="la-editor-status" aria-live="polite">
          <span className={`ui-badge${draft ? " ui-badge-warning" : ""}`}>{draft ? "Bản nháp" : "Chưa lưu nháp"}</span>
          <span>{busy === "save" ? "Đang lưu…" : snapshot !== saved ? "Có thay đổi chưa lưu" : draft ? "Đã lưu" : props.basedOn}</span>
        </div>
        <div className="la-editor-actions">
          <div className="ui-segmented" role="group" aria-label="Chế độ xem">
            <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>Soạn thảo</button>
            <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>Xem trước</button>
          </div>
          {draft && <button type="button" className="ui-btn ui-btn-danger-quiet" disabled={Boolean(busy)} onClick={() => setDialog("discard")}>Hủy bản nháp</button>}
          <button type="button" className="ui-btn" disabled={Boolean(busy) || (!dirty && Boolean(draft))} onClick={() => void save()}>Lưu nháp</button>
          <button type="button" className="ui-btn ui-btn-primary" disabled={Boolean(busy)} onClick={() => void openPublish()}>Xuất bản</button>
        </div>
      </div>

      {preview ? (
        <article className="ui-card la-preview" aria-label="Xem trước văn bản">
          <p className="ui-note">Đây là bản xem trước, văn bản chưa được công bố.</p>
          <h2 className="la-preview-title">{title}</h2>
          {intro && <div><LegalRichText doc={intro} /></div>}
          {sections.length > 1 && (
            <nav className="la-preview-toc" aria-label="Mục lục">
              <b>Mục lục</b>
              <ol>{sections.map((section) => <li key={section.key}><a href={`#${section.id}`}>{section.title || "(Chưa có tiêu đề)"}</a></li>)}</ol>
            </nav>
          )}
          {sections.map((section, index) => (
            <section key={section.key} id={section.id}>
              <h2>{index + 1}. {section.title || "(Chưa có tiêu đề)"}</h2>
              <LegalRichText doc={section.body} />
            </section>
          ))}
        </article>
      ) : (
        <div className="la-editor-form">
          <label className="ui-field ui-card">
            Tiêu đề văn bản
            <input className="ui-input" type="text" value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} />
          </label>

          <section className="ui-card">
            <header className="ui-card-head">
              <h2>Đoạn mở đầu</h2>
              {intro
                ? <button type="button" className="ui-btn ui-btn-sm" onClick={() => setIntro(null)}>Bỏ đoạn mở đầu</button>
                : <button type="button" className="ui-btn ui-btn-sm" onClick={() => setIntro(emptyDoc())}>Thêm đoạn mở đầu</button>}
            </header>
            {intro ? <RichTextField value={intro} onChange={setIntro} label="Đoạn mở đầu" internalLinks={sectionLinks} />
              : <p className="ui-note">Không có đoạn mở đầu. Đoạn này hiện ngay dưới tiêu đề, trước mục lục.</p>}
          </section>

          {sections.map((section, index) => (
            <section className="ui-card" key={section.key} aria-label={`Mục ${index + 1}`}>
              <header className="la-section-head">
                <span className="la-section-number">{index + 1}</span>
                <input className="ui-input" type="text" value={section.title} maxLength={200} placeholder="Tiêu đề mục"
                  aria-label={`Tiêu đề mục ${index + 1}`} onChange={(event) => updateSection(section.key, { title: event.target.value })} />
                <div className="la-section-tools">
                  <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" title="Chuyển lên" aria-label={`Chuyển mục ${index + 1} lên`} disabled={index === 0} onClick={() => moveSection(index, -1)}><SidebarIcon name="arrowUp" /></button>
                  <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" title="Chuyển xuống" aria-label={`Chuyển mục ${index + 1} xuống`} disabled={index === sections.length - 1} onClick={() => moveSection(index, 1)}><SidebarIcon name="arrowDown" /></button>
                  <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon ui-btn-danger-quiet" title="Xóa mục" aria-label={`Xóa mục ${index + 1}`} onClick={() => setDialog({ removeKey: section.key })}><SidebarIcon name="trash" /></button>
                </div>
              </header>
              <label className="la-anchor">
                <span title="Dùng trong liên kết tới đúng mục này">Mã neo</span>
                <span className="ui-group"><span aria-hidden="true">#</span><input type="text" value={section.id} maxLength={64} spellCheck={false}
                  onChange={(event) => updateSection(section.key, { id: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""), idLocked: true })} /></span>
              </label>
              <RichTextField value={section.body} onChange={(body) => updateSection(section.key, { body })} label={`Nội dung mục ${index + 1}`} internalLinks={sectionLinks} />
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm la-add" onClick={() => addSection(index)}><SidebarIcon name="plus" />Thêm mục bên dưới</button>
            </section>
          ))}
          {sections.length === 0 && (
            <div className="ui-card ui-empty">
              <b>Văn bản chưa có mục nào</b>
              <button type="button" className="ui-btn" onClick={() => addSection(-1)}><SidebarIcon name="plus" />Thêm mục đầu tiên</button>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={typeof dialog === "object" && dialog !== null}
        title="Xóa mục này?"
        description={<>Mục <b>{sections.find((section) => typeof dialog === "object" && dialog !== null && section.key === dialog.removeKey)?.title || "chưa có tiêu đề"}</b> sẽ bị xóa khỏi bản nháp. Các phiên bản đã xuất bản không bị ảnh hưởng.</>}
        confirmLabel="Xóa mục"
        tone="danger"
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          if (typeof dialog === "object" && dialog !== null) setSections((current) => current.filter((section) => section.key !== dialog.removeKey));
          setDialog(null);
        }}
      />

      <ConfirmDialog
        open={dialog === "discard"}
        title="Hủy bản nháp?"
        description="Toàn bộ nội dung bản nháp sẽ bị xóa. Các phiên bản đã xuất bản vẫn được giữ nguyên."
        confirmLabel="Hủy bản nháp"
        tone="danger"
        busy={busy === "discard"}
        onCancel={() => setDialog(null)}
        onConfirm={() => void discard()}
      />

      {dialog === "publish" && draft && (
        <PublishDialog
          documentId={props.documentId}
          documentLabel={props.documentLabel}
          detailPath={props.detailPath}
          draft={draft}
          requiresAcceptance={props.requiresAcceptance}
          nextVersionNumber={props.nextVersionNumber}
          latestEffectiveAt={props.latestEffectiveAt}
          onClose={() => setDialog(null)}
          onPublished={(path) => { setDialog(null); setSaved(snapshot); router.push(path); }}
        />
      )}
    </div>
  );
}

function PublishDialog({ documentId, documentLabel, detailPath, draft, requiresAcceptance, nextVersionNumber, latestEffectiveAt, onClose, onPublished }: {
  documentId: string;
  documentLabel: string;
  detailPath: string;
  draft: { versionId: string; updatedAt: string };
  requiresAcceptance: boolean;
  nextVersionNumber: number;
  latestEffectiveAt: string | null;
  onClose: () => void;
  onPublished: (path: string) => void;
}) {
  const [level, setLevel] = useState<"minor" | "major" | null>(null);
  const [summary, setSummary] = useState("");
  const [reacceptance, setReacceptance] = useState(false);
  const [timing, setTiming] = useState<"now" | "later">("now");
  const [effective, setEffective] = useState(() => localInputValue(new Date(Date.now() + 24 * 3600 * 1000)));
  const [notifyStores, setNotifyStores] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [minimum] = useState(() => {
    const earliest = Math.max(Date.now(), latestEffectiveAt ? Date.parse(latestEffectiveAt) : 0);
    return localInputValue(new Date(earliest));
  });

  const summaryOk = level === "major" ? summary.trim().length >= 10 : summary.trim().length <= 2000;
  const effectiveDate = timing === "later" ? new Date(effective) : null;
  const effectiveOk = timing === "now" || (effectiveDate !== null && !Number.isNaN(effectiveDate.getTime()) && effective >= minimum);
  const valid = level !== null && summaryOk && effectiveOk;

  async function publish() {
    if (!valid || !level) return;
    setError("");
    setBusy(true);
    const result = await publishLegalDraft({
      documentId,
      expectedUpdatedAt: draft.updatedAt,
      level,
      summary,
      reacceptance: level === "major" && reacceptance,
      effectiveAt: effectiveDate ? effectiveDate.toISOString() : null,
      notify: notifyStores,
    });
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    onPublished(`${detailPath}?message=${result.notifyError ? "published-notify-failed" : "published"}&version=${result.versionNumber}`);
  }

  return (
    <ConfirmDialog open title={`Xuất bản ${documentLabel}, phiên bản ${nextVersionNumber}`} confirmLabel="Xuất bản" busy={busy} confirmDisabled={!valid}
      onCancel={onClose} onConfirm={() => void publish()}
      description={<>Sau khi xuất bản, phiên bản này <b>không thể chỉnh sửa hay xóa</b>. Mọi thay đổi sau đó sẽ tạo bản nháp mới.</>}>
      <fieldset className="la-choice">
        <legend>Mức độ thay đổi</legend>
        <label><input type="radio" name="level" checked={level === "minor"} onChange={() => { setLevel("minor"); setReacceptance(false); }} />
          <span><b>Nhỏ</b>Sửa câu chữ, chính tả, định dạng; không đổi quyền và nghĩa vụ.</span></label>
        <label><input type="radio" name="level" checked={level === "major"} onChange={() => setLevel("major")} />
          <span><b>Quan trọng</b>Thay đổi quyền, nghĩa vụ, phí, phạm vi xử lý dữ liệu.</span></label>
      </fieldset>
      <label className="ui-field">
        <span className={level === "major" ? "ui-required" : undefined}>Ghi chú thay đổi</span>
        <textarea className="ui-textarea la-short" value={summary} maxLength={2000} rows={3} onChange={(event) => setSummary(event.target.value)}
          placeholder="Ví dụ: Bổ sung mục chuyển dữ liệu ra nước ngoài; làm rõ thời hạn lưu trữ." />
        <span className="ui-hint">{level === "major" ? "Ít nhất 10 ký tự." : "Không bắt buộc."}</span>
      </label>
      {level === "major" && requiresAcceptance && (
        <label className="al-check">
          <input type="checkbox" checked={reacceptance} onChange={(event) => setReacceptance(event.target.checked)} />
          <span><b>Yêu cầu người dùng chấp thuận lại.</b> Chủ cửa hàng và nhân viên phải đọc và bấm đồng ý phiên bản này trước khi tiếp tục dùng trang quản lý.</span>
        </label>
      )}
      <fieldset className="la-choice">
        <legend>Ngày có hiệu lực</legend>
        <div className="ui-segmented is-radio">
          <label><input type="radio" name="timing" checked={timing === "now"} onChange={() => setTiming("now")} /><span>Ngay khi xuất bản</span></label>
          <label><input type="radio" name="timing" checked={timing === "later"} onChange={() => setTiming("later")} /><span>Chọn thời điểm</span></label>
        </div>
        {timing === "later" && (
          <input className="ui-input" type="datetime-local" value={effective} min={minimum} onChange={(event) => setEffective(event.target.value)} aria-label="Thời điểm có hiệu lực" />
        )}
        {!effectiveOk && <p className="ui-error">Thời điểm phải sau hiện tại{latestEffectiveAt ? " và sau ngày hiệu lực của phiên bản trước" : ""}.</p>}
      </fieldset>
      <label className="al-check">
        <input type="checkbox" checked={notifyStores} onChange={(event) => setNotifyStores(event.target.checked)} />
        <span>Gửi thông báo trong trang quản lý tới tất cả cửa hàng.</span>
      </label>
      {error && <p className="ui-alert ui-alert-danger" role="alert">{error}</p>}
    </ConfirmDialog>
  );
}
