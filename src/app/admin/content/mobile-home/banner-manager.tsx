"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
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

const displayTime = (time: string | null) => {
  if (!time) return "Không giới hạn";
  const [date, hour] = inputTime(time).split("T");
  return date.split("-").reverse().join("/") + " · " + hour;
};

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
  const preview = useRef<HTMLElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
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
      <div className="ce-scroll">
        <fieldset className="ce-body" disabled={pending}>
          <section className="bm-content">
            <h3>Nội dung</h3>
            <div className="ce-pair">
              <div className="bm-stack">
                <label>
                  Tiêu đề
                  <input
                    ref={titleField}
                    name="title"
                    required
                    maxLength={80}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <label>
                  Dòng phụ
                  <input
                    name="subtitle"
                    maxLength={160}
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    placeholder="Không bắt buộc"
                  />
                </label>
                <label>
                  {target ? "Nhãn nút CTA" : "Nhãn trên ảnh"}
                  <input
                    name="tag"
                    maxLength={30}
                    value={tag}
                    onChange={(e) => setTag(e.target.value)}
                    placeholder={target ? "Khám phá ngay" : "Không bắt buộc"}
                  />
                </label>
              </div>
              <div className="bm-stack">
                <div className="ce-field">
                  <span>Ảnh banner</span>
                  <input
                    hidden
                    name="image_file"
                    type="file"
                    ref={file}
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const selected = e.target.files?.[0];
                      if (selected) void pick(selected);
                      else clear();
                    }}
                  />
                  <button
                    type="button"
                    className="bm-drop"
                    data-drag={drag}
                    onClick={() => file.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDrag(true);
                    }}
                    onDragLeave={() => setDrag(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDrag(false);
                      const selected = e.dataTransfer.files[0];
                      if (selected && !pending) void pick(selected);
                    }}
                  >
                    <SidebarIcon name="image" />
                    <span>
                      {checking
                        ? "Đang kiểm tra…"
                        : image
                          ? "Thay ảnh"
                          : "Chọn ảnh"}{" "}
                      hoặc kéo thả vào đây
                    </span>
                    <small>
                      PNG, JPG, WebP · Tối đa 3 MB
                      <br />
                      Từ 800 × 300 px · Tỷ lệ 3:2 đến 4:1
                    </small>
                  </button>
                </div>
                {problem && <small role="alert">{problem}</small>}
                {local ? (
                  <small className="bm-file">{fileName}</small>
                ) : (
                  <label>
                    Hoặc liên kết ảnh HTTPS
                    <input
                      name="image_url"
                      required
                      type="url"
                      pattern="https://.+"
                      maxLength={1000}
                      placeholder="https://"
                      value={url}
                      onChange={(e) => {
                        setUrl(e.target.value);
                        setProblem("");
                      }}
                    />
                  </label>
                )}
                <div className="bm-links">
                  {(local || url || problem) && (
                    <button
                      type="button"
                      className="ce-link ce-remove"
                      onClick={clear}
                    >
                      Gỡ ảnh
                    </button>
                  )}
                  {item?.image_url && url !== item.image_url && (
                    <button
                      type="button"
                      className="ce-link"
                      onClick={() => {
                        clear();
                        setUrl(item.image_url!);
                      }}
                    >
                      Khôi phục ảnh cũ
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>
          <section>
            <h3>Điều hướng</h3>
            <Navigation
              item={item}
              categories={categories}
              fallback=""
              onType={setTarget}
            />
          </section>
          <section>
            <h3>Lịch hiển thị</h3>
            <div className="ce-pair">
              <label>
                Bắt đầu
                <input
                  type="datetime-local"
                  name="start_at"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label>
                Kết thúc
                <input
                  type="datetime-local"
                  name="end_at"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
            </div>
            {invalidDates && (
              <small role="alert">
                Thời gian kết thúc phải sau thời gian bắt đầu.
              </small>
            )}
            <label>
              Trạng thái sau khi xuất bản
              <select
                name="is_active"
                defaultValue={item?.is_active === false ? "off" : "on"}
              >
                <option value="on">Hiển thị theo lịch</option>
                <option value="off">Ẩn banner</option>
              </select>
            </label>
            <small>
              Giờ Việt Nam (UTC+7). Để trống hai mốc để dùng lịch chung của mục
              banner.
            </small>
          </section>
        </fieldset>
        <aside ref={preview} tabIndex={-1} className="bm-preview">
          <h3>Xem trước trên app</h3>
          <button
            type="button"
            className="bm-jump ce-link"
            onClick={() => titleField.current?.focus()}
          >
            Quay lại nội dung
          </button>
          <div className="bm-slide">
            {image ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={image}
                  alt=""
                  src={image}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setProblem(
                      "Không hiển thị được ảnh. Kiểm tra liên kết hoặc chọn tệp khác.",
                    )
                  }
                />
                <div className="bm-caption">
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
          <small>
            Ảnh được cắt giữa theo khung app. Đặt nội dung chính của ảnh ở bên
            phải để tránh phần chữ.
          </small>
        </aside>
      </div>
      <div className="ce-footer">
        <button
          type="button"
          className="bm-jump ce-link"
          onClick={() => {
            preview.current?.focus();
            preview.current?.scrollIntoView({ block: "nearest" });
          }}
        >
          Xem trước
        </button>
        <button
          type="button"
          className="content-secondary"
          onClick={close}
          disabled={pending}
        >
          Hủy
        </button>
        <button
          type="submit"
          className="content-primary"
          disabled={
            pending || checking || invalidDates || (!!local && !!problem)
          }
        >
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
    if (
      command === "delete" &&
      !window.confirm(
        "Xóa banner “" +
          item.title +
          "” khỏi bản nháp? Thay đổi sẽ áp dụng trên app sau khi xuất bản.",
      )
    )
      return;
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
    <section id="items" aria-labelledby="items-title" className="bm-panel">
      <div className="bm-head">
        <div>
          <h2 id="items-title">
            Danh sách banner <span>{items.length}</span>
          </h2>
          <p>
            Kéo để đổi thứ tự hoặc dùng các nút mũi tên. Xuất bản để cập nhật
            trên app.
          </p>
        </div>
        <button
          type="button"
          className="content-primary"
          disabled={pending}
          onClick={() => edit()}
        >
          <SidebarIcon name="plus" />
          Thêm banner
        </button>
      </div>
      {message && (
        <Toast
          message={
            success ? `${message} Xuất bản để cập nhật trên app.` : message
          }
          variant={success ? "success" : "error"}
        />
      )}
      {removedCount > 0 && (
        <p role="status">
          {removedCount} banner đã gỡ trong bản nháp. Bản đã xuất bản vẫn giữ
          các banner này.
        </p>
      )}
      {!published && (
        <p role="alert">Chưa đối chiếu được trạng thái xuất bản.</p>
      )}
      {pending && <span role="status">Đang cập nhật…</span>}
      {!items.length ? (
        <div className="bm-empty">
          <SidebarIcon name="image" />
          <strong>Chưa có banner</strong>
          <span>
            {section.settings.fallback === "store_banners"
              ? "App sẽ dùng ảnh bìa cửa hàng khi không có banner phù hợp."
              : "Thêm ảnh và nội dung cho trang chủ app."}
          </span>
        </div>
      ) : (
        <ol className="bm-list" aria-busy={pending}>
          {items.map((item, index) => {
            const status =
              now && published
                ? bannerState(item, section, live.get(item.id), now)
                : "—";
            const source = items.find((row) => row.id === dragging);
            return (
              <li
                key={item.id}
                data-over={over === item.id && dragging !== item.id}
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
                  if (source && item.id !== source.id)
                    change(source, "move-banner", item.id);
                }}
              >
                <div className="bm-order">
                  <span
                    draggable={!pending}
                    title="Kéo để sắp xếp"
                    onDragStart={(e) => {
                      setDragging(item.id);
                      e.dataTransfer.setData("text/plain", item.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => {
                      setDragging("");
                      setOver("");
                    }}
                  >
                    ⠿ {index + 1}
                  </span>
                  <div>
                    <button
                      type="button"
                      title="Đưa lên"
                      disabled={pending || index === 0}
                      onClick={() => change(item, "up")}
                    >
                      <SidebarIcon name="arrowUp" />
                    </button>
                    <button
                      type="button"
                      title="Đưa xuống"
                      disabled={pending || index === items.length - 1}
                      onClick={() => change(item, "down")}
                    >
                      <SidebarIcon name="arrowDown" />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  className="bm-thumb"
                  title={"Sửa " + item.title}
                  onClick={() => edit(item)}
                  disabled={pending}
                >
                  {item.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      loading="lazy"
                      alt={item.title ?? ""}
                      src={item.image_url}
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <SidebarIcon name="image" />
                  )}
                </button>
                <div className="bm-info">
                  <strong>{item.title}</strong>
                  <span className="bm-status" data-state={status}>
                    {status}
                  </span>
                  <small>
                    {item.target_type
                      ? targetTypes[item.target_type].split(" (")[0]
                      : "Không điều hướng"}
                  </small>
                </div>
                <dl aria-label="Theo giờ Việt Nam">
                  <div>
                    <dt>Bắt đầu</dt>
                    <dd>{displayTime(item.start_at)}</dd>
                  </div>
                  <div>
                    <dt>Kết thúc</dt>
                    <dd>{displayTime(item.end_at)}</dd>
                  </div>
                </dl>
                <div className="bm-tools">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => edit(item)}
                  >
                    <SidebarIcon name="pencil" />
                    Sửa
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    title={item.is_active ? "Ẩn banner" : "Bật banner"}
                    onClick={() => change(item, item.is_active ? "off" : "on")}
                  >
                    <SidebarIcon name={item.is_active ? "eyeOff" : "eye"} />
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    title="Nhân bản"
                    onClick={() => change(item, "copy-banner")}
                  >
                    <SidebarIcon name="copy" />
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    title="Xóa banner"
                    onClick={() => change(item, "delete")}
                  >
                    <SidebarIcon name="trash" />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <dialog
        ref={dialog}
        className="ce-dialog bm-dialog"
        aria-labelledby={heading}
        onClose={() => setEditor(null)}
      >
        {editor && (
          <form action={saveAction} className="content-form" onReset={close}>
            <div className="ce-head">
              <h2 id={heading}>
                {editor.item ? "Chỉnh sửa banner" : "Thêm banner"}
              </h2>
              <button type="button" aria-label="Đóng" onClick={close}>
                <SidebarIcon name="close" />
              </button>
            </div>
            <input type="hidden" name="section_id" value={section.id} />
            {editor.item && (
              <input type="hidden" name="item_id" value={editor.item.id} />
            )}
            <BannerFields
              item={editor.item}
              categories={categories}
              close={close}
            />
          </form>
        )}
      </dialog>
    </section>
  );
}
