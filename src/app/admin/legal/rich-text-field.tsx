"use client";

import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { useState } from "react";
import { safeLegalHref, type LegalDoc } from "@/lib/legal/content";

export type LegalInternalLink = { label: string; href: string };

/*
 * One TipTap editor for a section body. The schema only has what validateLegalContent accepts:
 * headings 3–4, paragraphs, bold/italic/underline, links, lists, quotes, tables and rules. Pasted
 * content is reduced to that schema by the editor, and saved content is validated again on the server.
 */
const extensions = [
  StarterKit.configure({
    heading: { levels: [3, 4] },
    code: false,
    codeBlock: false,
    strike: false,
    link: {
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      defaultProtocol: "https",
      isAllowedUri: (url) => Boolean(safeLegalHref(url)),
      HTMLAttributes: { rel: "noopener noreferrer nofollow", target: null },
    },
  }),
  TableKit.configure({ table: { resizable: false } }),
];

export default function RichTextField({ value, onChange, label, internalLinks }: {
  value: LegalDoc;
  onChange: (value: LegalDoc) => void;
  label: string;
  internalLinks: LegalInternalLink[];
}) {
  const editor = useEditor({
    extensions,
    content: value,
    immediatelyRender: false,
    editorProps: { attributes: { class: "la-prose", "aria-label": label, "aria-multiline": "true", role: "textbox" } },
    onUpdate: ({ editor: current }) => onChange(current.getJSON() as LegalDoc),
  });

  return (
    <div className="la-richtext">
      {editor ? <Toolbar editor={editor} internalLinks={internalLinks} /> : <div className="la-toolbar is-loading" aria-hidden="true" />}
      {editor ? <EditorContent editor={editor} /> : <div className="la-prose la-skeleton" aria-busy="true">Đang tải trình soạn thảo…</div>}
    </div>
  );
}

function Toolbar({ editor, internalLinks }: { editor: Editor; internalLinks: LegalInternalLink[] }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      underline: current.isActive("underline"),
      h3: current.isActive("heading", { level: 3 }),
      h4: current.isActive("heading", { level: 4 }),
      bullet: current.isActive("bulletList"),
      ordered: current.isActive("orderedList"),
      quote: current.isActive("blockquote"),
      link: current.isActive("link"),
      href: (current.getAttributes("link").href as string | undefined) ?? "",
      table: current.isActive("table"),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState("");
  const [linkError, setLinkError] = useState("");

  const chain = () => editor.chain().focus();
  const button = (key: string, text: string, title: string, active: boolean, run: () => void, disabled = false) => (
    <button key={key} type="button" className={`la-tool${active ? " is-active" : ""}`} title={title} aria-label={title} aria-pressed={active} disabled={disabled}
      onMouseDown={(event) => event.preventDefault()} onClick={run}>{text}</button>
  );

  function openLink() {
    setLinkValue(state.href);
    setLinkError("");
    setLinkOpen(true);
  }

  function applyLink(value = linkValue) {
    const href = safeLegalHref(value);
    if (!href) {
      setLinkError("Chỉ dùng https://, mailto:, tel:, đường dẫn bắt đầu bằng / hoặc #mục.");
      return;
    }
    const range = chain().extendMarkRange("link");
    if (editor.state.selection.empty && !state.link) range.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    else range.setLink({ href }).run();
    setLinkOpen(false);
  }

  return (
    <div className="la-toolbar" role="toolbar" aria-label="Định dạng nội dung">
      <div className="la-tool-group">
        {button("p", "¶", "Đoạn văn", !state.h3 && !state.h4, () => chain().setParagraph().run())}
        {button("h3", "H3", "Tiêu đề nhỏ", state.h3, () => chain().toggleHeading({ level: 3 }).run())}
        {button("h4", "H4", "Tiêu đề phụ", state.h4, () => chain().toggleHeading({ level: 4 }).run())}
      </div>
      <div className="la-tool-group">
        {button("b", "B", "In đậm (Ctrl+B)", state.bold, () => chain().toggleBold().run())}
        {button("i", "I", "In nghiêng (Ctrl+I)", state.italic, () => chain().toggleItalic().run())}
        {button("u", "U", "Gạch chân (Ctrl+U)", state.underline, () => chain().toggleUnderline().run())}
        {button("link", "🔗", "Chèn hoặc sửa liên kết", state.link, openLink)}
      </div>
      <div className="la-tool-group">
        {button("ul", "•", "Danh sách gạch đầu dòng", state.bullet, () => chain().toggleBulletList().run())}
        {button("ol", "1.", "Danh sách đánh số", state.ordered, () => chain().toggleOrderedList().run())}
        {button("quote", "❝", "Trích dẫn", state.quote, () => chain().toggleBlockquote().run())}
        {button("hr", "—", "Đường kẻ ngang", false, () => chain().setHorizontalRule().run())}
      </div>
      <div className="la-tool-group">
        {!state.table && button("table", "▦", "Chèn bảng 3×3", false, () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
        {state.table && <>
          {button("row", "+ Hàng", "Thêm hàng bên dưới", false, () => chain().addRowAfter().run())}
          {button("col", "+ Cột", "Thêm cột bên phải", false, () => chain().addColumnAfter().run())}
          {button("delrow", "− Hàng", "Xóa hàng", false, () => chain().deleteRow().run())}
          {button("delcol", "− Cột", "Xóa cột", false, () => chain().deleteColumn().run())}
          {button("deltable", "Xóa bảng", "Xóa bảng", false, () => chain().deleteTable().run())}
        </>}
      </div>
      <div className="la-tool-group">
        {button("undo", "↶", "Hoàn tác (Ctrl+Z)", false, () => chain().undo().run(), !state.canUndo)}
        {button("redo", "↷", "Làm lại (Ctrl+Shift+Z)", false, () => chain().redo().run(), !state.canRedo)}
      </div>

      {linkOpen && (
        <div className="la-link-popover" role="group" aria-label="Liên kết">
          <label>
            Địa chỉ liên kết
            <input type="text" value={linkValue} placeholder="https://… hoặc /phap-ly/… hoặc #muc" autoFocus
              onChange={(event) => { setLinkValue(event.target.value); setLinkError(""); }}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); applyLink(); } if (event.key === "Escape") setLinkOpen(false); }} />
          </label>
          {internalLinks.length > 0 && (
            <label>
              Hoặc chọn liên kết nội bộ
              <select value="" onChange={(event) => { if (event.target.value) { setLinkValue(event.target.value); applyLink(event.target.value); } }}>
                <option value="">— Chọn —</option>
                {internalLinks.map((link) => <option key={link.href} value={link.href}>{link.label}</option>)}
              </select>
            </label>
          )}
          {linkError && <p className="la-field-error" role="alert">{linkError}</p>}
          <div className="la-link-actions">
            {state.link && <button type="button" className="la-button" onClick={() => { chain().extendMarkRange("link").unsetLink().run(); setLinkOpen(false); }}>Bỏ liên kết</button>}
            <button type="button" className="la-button" onClick={() => setLinkOpen(false)}>Đóng</button>
            <button type="button" className="la-button is-primary" onClick={() => applyLink()}>Áp dụng</button>
          </div>
        </div>
      )}
    </div>
  );
}
