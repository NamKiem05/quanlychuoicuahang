"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import { imageInfo, bannerImageProblem } from "@/lib/image-info";
import {
  inputTime,
  targetTypes,
  type HomeSection,
  type HomeSectionItem,
  type TargetType,
} from "@/lib/mobile-home";
import RowMenu from "../../row-menu";
import GripIcon from "./grip";
import Navigation from "./navigation-fields";

type Action = (data: FormData) => Promise<void>;
type Props = {
  section: HomeSection;
  items: HomeSectionItem[];
  published: HomeSectionItem[] | null;
  categories: { name: string; slug: string }[];
  message?: string;
  success: boolean;
  saveAction: Action;
  changeAction: Action;
};

const displayTime = (time: string) => {
  const [date, hour] = inputTime(time).split("T");
  return `${hour} ${date.split("-").reverse().join("/")}`;
};

const stateTones: Record<ReturnType<typeof bannerState>, string> = { "Đang hiển thị": " ui-badge-success", "Đã lên lịch": " ui-badge-info", "Bản nháp": " ui-badge-warning", "Đã ẩn": "" };

function bannerState(
  item: HomeSectionItem,
  section: HomeSection,
  live: HomeSectionItem | undefined,
  now: number,
) {
  const start = Math.max(
    Date.parse(section.start_at ?? "") || 0,
    Date.parse(item.start_at ?? "") || 0,
  );
  const end = Math.min(
    Date.parse(section.end_at ?? "") || Infinity,
    Date.parse(item.end_at ?? "") || Infinity,
  );
  if (!section.is_active || !item.is_active || now >= end || end <= start)
    return "Đã ẩn";
  if (
    section.status === "draft" ||
    !live ||
    !item.image_url ||
    Object.keys(live).some(
      (key) =>
        item[key as keyof HomeSectionItem] !==
        live[key as keyof HomeSectionItem],
    )
  )
    return "Bản nháp";
  return start > now ? "Đã lên lịch" : "Đang hiển thị";
}

function BannerFields({
  item,
  categories,
  close,
}: Pick<Props, "categories"> & { item?: HomeSectionItem; close: () => void }) {
  const { pending } = useFormStatus();
  const [title, setTitle] = useState(item?.title ?? "");
  const [subtitle, setSubtitle] = useState(item?.subtitle ?? "");
  const [tag, setTag] = useState(item?.tag ?? "");
  const [target, setTarget] = useState<TargetType | "">(
    item?.target_type ?? "",
  );
  const [url, setUrl] = useState(item?.image_url ?? "");
  const [fileName, setFileName] = useState("");
  const [local, setLocal] = useState("");
  const [problem, setProblem] = useState("");
  const [checking, setChecking] = useState(false);
  const [drag, setDrag] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const [start, setStart] = useState(inputTime(item?.start_at ?? null));
  const [end, setEnd] = useState(inputTime(item?.end_at ?? null));
  const invalidDates = !!start && !!end && end <= start;
  const image = local || (/^https:\/\/\S+$/.test(url.trim()) ? url.trim() : "");
  useEffect(
    () => () => {
      if (local) URL.revokeObjectURL(local);
    },
    [local],
  );

  function clear() {
    revision.current++;
    if (file.current) file.current.value = "";
    setLocal("");
    setUrl("");
    setProblem("");
    setChecking(false);
  }
  async function pick(selected: File) {
    const version = ++revision.current;
    setChecking(true);
    setLocal("");
    setProblem("");
    try {
      const info =
        selected.size > 3 * 1024 * 1024
          ? null
          : imageInfo(new Uint8Array(await selected.arrayBuffer()));
      if (version !== revision.current || !file.current) return;
      const error = bannerImageProblem(info, selected.size);
      if (error) {
        file.current.value = "";
        setProblem(error);
        return;
      }
      const transfer = new DataTransfer();
      transfer.items.add(selected);
      file.current.files = transfer.files;
      setFileName(selected.name);
      setLocal(URL.createObjectURL(selected));
      setUrl("");
    } catch {
      if (version === revision.current)
        setProblem("Không đọc được tệp. Vui lòng chọn lại ảnh.");
    } finally {
      if (version === revision.current) setChecking(false);
    }
  }

  return (
    <>
      <div className="mh-banner-body">
        <fieldset className="ui-dialog-body mh-dialog-fields" disabled={pending}>
          <section className="ui-form-section">
            <label className="ui-field">
              <span className="ui-required">Tiêu đề</span>
              <input className="ui-input" name="title" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <div className="ui-form-grid">
              <label className="ui-field">
                Dòng phụ
                <input className="ui-input" name="subtitle" maxLength={160} value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="Không bắt buộc" />
              </label>
              <label className="ui-field">
                {target ? "Chữ trên nút" : "Nhãn trên ảnh"}
                <input className="ui-input" name="tag" maxLength={30} value={tag} onChange={(e) => setTag(e.target.value)} placeholder={target ? "Khám phá ngay" : "Không bắt buộc"} />
              </label>
            </div>
          </section>
          <section className="ui-form-section">
            <h3>Ảnh banner</h3>
            <input hidden name="image_file" type="file" ref={file} accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const selected = e.target.files?.[0];
                if (selected) void pick(selected);
                else clear();
              }} />
            <button type="button" className="mh-drop" data-drag={drag || undefined}
              onClick={() => file.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                const selected = e.dataTransfer.files[0];
                if (selected && !pending) void pick(selected);
              }}>
              <SidebarIcon name="image" />
              <b>{checking ? "Đang kiểm tra ảnh…" : `${image ? "Đổi ảnh" : "Chọn ảnh"} hoặc kéo thả vào đây`}</b>
              <span>PNG, JPG hoặc WebP, tối đa 3 MB, từ 800 × 300 px, tỷ lệ 3:2 đến 4:1</span>
            </button>
            {problem && <span className="ui-error" role="alert">{problem}</span>}
            {local ? <span className="ui-hint">Đã chọn: {fileName}</span> : (
              <label className="ui-field">
                Hoặc dán link ảnh
                <input className="ui-input" name="image_url" required type="url" pattern="https://.+" maxLength={1000} placeholder="https://" value={url}
                  onChange={(e) => { setUrl(e.target.value); setProblem(""); }} />
              </label>
            )}
            {(local || url || problem || item?.image_url) && <div className="mh-media-actions">
              {(local || url || problem) && <button type="button" className="ui-btn ui-btn-sm" onClick={clear}>Gỡ ảnh</button>}
              {item?.image_url && url !== item.image_url && (
                <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => { clear(); setUrl(item.image_url!); }}>Khôi phục ảnh cũ</button>
              )}
            </div>}
          </section>
          <section className="ui-form-section">
            <h3>Khi khách bấm vào</h3>
            <Navigation item={item} categories={categories} fallback="" onType={setTarget} />
          </section>
          <section className="ui-form-section">
            <h3>Lịch hiển thị</h3>
            <div className="ui-form-grid">
              <label className="ui-field">
                Bắt đầu
                <input className="ui-input" type="datetime-local" name="start_at" value={start} onChange={(e) => setStart(e.target.value)} />
              </label>
              <label className="ui-field">
                Kết thúc
                <input className="ui-input" type="datetime-local" name="end_at" value={end} onChange={(e) => setEnd(e.target.value)} aria-invalid={invalidDates || undefined} />
              </label>
            </div>
            {invalidDates && <span className="ui-error" role="alert">Thời gian kết thúc phải sau thời gian bắt đầu.</span>}
            <label className="ui-field">
              Trạng thái sau khi xuất bản
              <select className="ui-select" name="is_active" defaultValue={item?.is_active === false ? "off" : "on"}>
                <option value="on">Hiển thị theo lịch</option>
                <option value="off">Ẩn banner</option>
              </select>
            </label>
            <p className="ui-note">Giờ Việt Nam. Để trống hai mốc để dùng lịch chung của mục banner.</p>
          </section>
        </fieldset>
        <aside className="mh-banner-preview">
          <h3>Xem trước trên app</h3>
          <div className="mh-slide">
            {image ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img key={image} alt="" src={image} referrerPolicy="no-referrer"
                  onError={() => setProblem("Không hiển thị được ảnh. Kiểm tra liên kết hoặc chọn tệp khác.")} />
                <div className="mh-caption">
                  {!target && tag && <em>{tag}</em>}
                  <strong>{title}</strong>
                  {subtitle && <span>{subtitle}</span>}
                  {target && <b>{tag.trim() || "Khám phá ngay"} ›</b>}
                </div>
              </>
            ) : (
              <span>Chọn ảnh để xem trước</span>
            )}
          </div>
          <p className="ui-note">Ảnh được cắt giữa theo khung app. Đặt nội dung chính của ảnh ở bên phải để tránh phần chữ.</p>
        </aside>
      </div>
      <div className="ui-dialog-actions">
        <button type="button" className="ui-btn" onClick={close} disabled={pending}>Hủy</button>
        <button type="submit" className="ui-btn ui-btn-primary" disabled={pending || checking || invalidDates || (!!local && !!problem)}>
          {pending ? "Đang lưu…" : item ? "Lưu thay đổi" : "Thêm banner"}
        </button>
      </div>
    </>
  );
}

export default function BannerManager({
  section,
  items,
  published,
  categories,
  message,
  success,
  saveAction,
  changeAction,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [editor, setEditor] = useState<{ item?: HomeSectionItem } | null>(null);
  const [dragging, setDragging] = useState("");
  const [over, setOver] = useState("");
  const [pending, run] = useTransition();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const first = setTimeout(update, 0);
    const clock = setInterval(update, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(clock);
    };
  }, []);
  const live = new Map(published?.map((item) => [item.id, item]));
  const removedCount =
    published?.filter((item) => !items.some((row) => row.id === item.id))
      .length ?? 0;
  function edit(item?: HomeSectionItem) {
    setEditor({ item });
    dialog.current?.showModal();
  }
  const close = () => dialog.current?.close();
  function change(item: HomeSectionItem, command: string, target?: string) {
    if (pending) return;
    const data = new FormData();
    data.set("section_id", section.id);
    data.set("item_id", item.id);
    data.set("change", command);
    if (target) {
      data.set("target_id", target);
      data.set("order", JSON.stringify(items.map((row) => row.id)));
    }
    run(async () => {
      await changeAction(data);
    });
  }

  return (
    <section id="items" aria-labelledby="items-title" className="ui-card">
      <header className="ui-card-head">
        <div>
          <h2 id="items-title">Danh sách banner <span className="ui-count">{items.length}</span></h2>
          <p>Kéo tay nắm hoặc bấm mũi tên để đổi thứ tự. Xuất bản để cập nhật trên app.</p>
        </div>
        <button type="button" className="ui-btn" disabled={pending} onClick={() => edit()}><SidebarIcon name="plus" />Thêm banner</button>
      </header>
      {message && <Toast message={success ? `${message} Xuất bản để cập nhật trên app.` : message} variant={success ? "success" : "error"} />}
      {removedCount > 0 && <p className="ui-alert ui-alert-info mh-banner-note" role="status">{removedCount} banner đã gỡ trong bản nháp. Khách vẫn thấy cho tới khi bạn xuất bản.</p>}
      {!published && <p className="ui-alert ui-alert-warning mh-banner-note" role="alert">Chưa đối chiếu được trạng thái xuất bản.</p>}
      <span className="sr-only" role="status">{pending ? "Đang cập nhật…" : ""}</span>
      {!items.length ? (
        <div className="ui-empty">
          <b>Chưa có banner</b>
          <p>{section.settings.fallback === "store_banners" ? "App sẽ dùng ảnh bìa cửa hàng khi không có banner phù hợp." : "Thêm ảnh và nội dung cho trang chủ app."}</p>
        </div>
      ) : (
        <ol className="mh-list" aria-busy={pending}>
          {items.map((item, index) => {
            const status = now && published ? bannerState(item, section, live.get(item.id), now) : null;
            const source = items.find((row) => row.id === dragging);
            return (
              <li key={item.id} className="mh-row" data-muted={!item.is_active || undefined}
                data-dragging={dragging === item.id || undefined} data-over={(over === item.id && dragging !== item.id) || undefined}
                onDragOver={(e) => {
                  if (dragging) {
                    e.preventDefault();
                    setOver(item.id);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver("");
                  setDragging("");
                  if (source && item.id !== source.id) change(source, "move-banner", item.id);
                }}>
                <span className="mh-grip" draggable={!pending} title="Kéo để đổi thứ tự" aria-hidden="true"
                  onDragStart={(e) => {
                    setDragging(item.id);
                    e.dataTransfer.setData("text/plain", item.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => { setDragging(""); setOver(""); }}><GripIcon /></span>
                <div className="mh-order">
                  <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" aria-label={`Đưa "${item.title}" lên trên`} disabled={pending || index === 0} onClick={() => change(item, "up")}><SidebarIcon name="arrowUp" /></button>
                  <span>{index + 1}</span>
                  <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" aria-label={`Đưa "${item.title}" xuống dưới`} disabled={pending || index === items.length - 1} onClick={() => change(item, "down")}><SidebarIcon name="arrowDown" /></button>
                </div>
                <button type="button" className="mh-banner-thumb" aria-label={`Sửa "${item.title}"`} onClick={() => edit(item)} disabled={pending}>
                  {item.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img loading="lazy" alt="" src={item.image_url} referrerPolicy="no-referrer" />
                  ) : <SidebarIcon name="image" />}
                </button>
                <div className="mh-body">
                  <div className="mh-title"><h3>{item.title}</h3>{status && <span className={`ui-badge${stateTones[status]}`}>{status}</span>}</div>
                  <p>{item.target_type ? targetTypes[item.target_type].split(" (")[0] : "Bấm vào không mở trang nào"}</p>
                  <p>{item.start_at || item.end_at ? `Từ ${item.start_at ? displayTime(item.start_at) : "khi xuất bản"}${item.end_at ? ` đến ${displayTime(item.end_at)}` : ", không hạn"}` : "Theo lịch chung của mục"}</p>
                </div>
                <div className="mh-tools">
                  <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={pending} aria-label={`${item.is_active ? "Ẩn" : "Bật"} "${item.title}"`} onClick={() => change(item, item.is_active ? "off" : "on")}>{item.is_active ? "Ẩn" : "Bật"}</button>
                  <button type="button" className="ui-btn ui-btn-sm" disabled={pending} onClick={() => edit(item)}>Sửa</button>
                  <RowMenu label={`Thao tác khác với ${item.title}`}>
                    <button type="button" disabled={pending} onClick={() => change(item, "copy-banner")}>Nhân bản</button>
                    <form action={() => change(item, "delete")}>
                      <ConfirmSubmit className="is-danger" danger confirmLabel="Xóa banner" message={`Xóa banner này khỏi bản nháp? “${item.title}” chỉ mất trên app sau khi bạn xuất bản.`}>Xóa</ConfirmSubmit>
                    </form>
                  </RowMenu>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <dialog ref={dialog} className="ui-dialog al-dialog-wide mh-banner-dialog" aria-labelledby={heading} onMouseDown={closeOnBackdrop} onClose={() => setEditor(null)}>
        <DialogHead id={heading} title={editor?.item ? "Sửa banner" : "Thêm banner"} onClose={close} />
        {editor && (
          <form action={saveAction} onReset={close}>
            <input type="hidden" name="section_id" value={section.id} />
            {editor.item && <input type="hidden" name="item_id" value={editor.item.id} />}
            <BannerFields item={editor.item} categories={categories} close={close} />
          </form>
        )}
      </dialog>
    </section>
  );
}
