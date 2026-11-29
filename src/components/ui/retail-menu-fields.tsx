"use client";

import { retailMenuColors, themePageKinds, validPageOgImage, type RetailMenu, type RetailMenuItem, type ThemePage } from "@/lib/theme-pages";

export default function RetailMenuFields({ menu, pages, onChange }: {
  menu: RetailMenu; pages: ThemePage[]; onChange: (menu: RetailMenu) => void;
}) {
  const targets = pages.filter(page => page.kind !== "product");
  function changeItem(id: string, patch: Partial<RetailMenuItem>) {
    onChange({ ...menu, links: menu.links.map(item => item.id === id ? { ...item, ...patch } : item) });
  }
  function move(from: number, to: number) {
    if (from === to || !menu.links[from] || !menu.links[to]) return;
    const links = [...menu.links];
    links.splice(to, 0, ...links.splice(from, 1));
    onChange({ ...menu, links });
  }
  return <>
    <label>Nguồn liên kết
      <select value={menu.mode} onChange={event => onChange({ ...menu, mode: event.target.value === "custom" ? "custom" : "auto" })}>
        <option value="auto">Tự động từ các trang bật Hiển thị trong menu</option><option value="custom">Tùy chỉnh</option>
      </select>
    </label>
    <label>Căn menu
      <select value={menu.align ?? "start"} onChange={event => onChange({ ...menu, align: event.target.value as RetailMenu["align"] })}>
        <option value="start">Trái</option><option value="center">Giữa</option><option value="end">Phải</option>
      </select>
    </label>
    {(Object.keys(retailMenuColors) as (keyof typeof retailMenuColors)[]).map(key => <label key={key}>{retailMenuColors[key]}
      <input type="color" value={menu.colors?.[key] ?? (key === "text" ? "#1a293c" : "#245cc7")}
        onChange={event => onChange({ ...menu, colors: { ...menu.colors, [key]: event.target.value } })} />
    </label>)}
    {menu.mode === "custom" && <>
      {menu.links.map((item, index) => <fieldset key={item.id}
        onDragOver={event => { if (event.dataTransfer.types.includes("application/x-growdesk-menu-item")) event.preventDefault(); }}
        onDrop={event => {
          const id = event.dataTransfer.getData("application/x-growdesk-menu-item");
          if (id) { event.preventDefault(); move(menu.links.findIndex(link => link.id === id), index); }
        }}>
        <legend>{item.label || "Liên kết"}</legend>
        <div className="theme-studio-tools">
          <button draggable type="button" onDragStart={event => event.dataTransfer.setData("application/x-growdesk-menu-item", item.id)}
            disabled={index === 0} onClick={() => move(index, index - 1)} aria-label={`Đưa ${item.label} lên`}>↑</button>
          <button draggable type="button" onDragStart={event => event.dataTransfer.setData("application/x-growdesk-menu-item", item.id)}
            disabled={index === menu.links.length - 1} onClick={() => move(index, index + 1)} aria-label={`Đưa ${item.label} xuống`}>↓</button>
          <button type="button" onClick={() => onChange({ ...menu, links: menu.links.filter(link => link.id !== item.id) })}>Gỡ khỏi menu</button>
        </div>
        <label>Tên hiển thị<input value={item.label} maxLength={60} onChange={event => changeItem(item.id, { label: event.target.value })} /></label>
        <label>Loại đích
          <select value={item.kind} onChange={event => {
            const kind = event.target.value as RetailMenuItem["kind"];
            changeItem(item.id, { kind, target: kind === "page" ? targets[0]?.id ?? "" : "" });
          }}><option value="page">Trang</option><option value="category">Danh mục sản phẩm</option><option value="external">URL HTTPS</option></select>
        </label>
        {item.kind === "page" ? <label>Trang đích
          <select value={item.target} onChange={event => changeItem(item.id, { target: event.target.value })}>
            <option value="">Chọn trang</option>
            {targets.map(page => <option key={page.id} value={page.id}>{page.title || themePageKinds[page.kind]}{page.visible ? "" : " (đang ẩn)"}</option>)}
          </select>
        </label> : <label>{item.kind === "category" ? "Tên danh mục tại cửa hàng" : "Địa chỉ HTTPS"}
          <input maxLength={item.kind === "category" ? 100 : 2048} value={item.target}
            aria-invalid={item.kind === "external" && !validPageOgImage(item.target) || undefined}
            onChange={event => changeItem(item.id, { target: event.target.value })} />
        </label>}
        <label><input type="checkbox" checked={Boolean(item.hidden)} onChange={event => changeItem(item.id, { hidden: event.target.checked })} /> Ẩn mục này</label>
      </fieldset>)}
      <button type="button" disabled={menu.links.length >= 16 || !targets.length} onClick={() => onChange({
        ...menu, links: [...menu.links, { id: crypto.randomUUID(), kind: "page", label: targets[0].title || "Trang chủ", target: targets[0].id }],
      })}>Thêm mục menu</button>
    </>}
  </>;
}
