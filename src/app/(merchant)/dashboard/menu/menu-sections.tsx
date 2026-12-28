"use client";

import { useState, type ReactNode } from "react";

type Tab = "items" | "categories";

/**
 * The dish list and the category list of the menu page. Wide screens show them side by side; narrow
 * screens (the two would stack, categories far below a long list) show one at a time under a tab bar.
 */
export default function MenuSections({ itemsLabel, itemCount, categoryCount, items, categories }: {
  itemsLabel: string; itemCount: number; categoryCount: number; items: ReactNode; categories: ReactNode;
}) {
  const [tab, setTab] = useState<Tab>("items");
  const tabs: { id: Tab; label: string; count: number; panel: string }[] = [
    { id: "items", label: itemsLabel, count: itemCount, panel: "products-list" },
    { id: "categories", label: "Danh mục", count: categoryCount, panel: "categories" },
  ];

  return <>
    <div className="ui-tabs dm-tabs" role="tablist" aria-label="Phần thực đơn">
      {tabs.map((entry) => <button key={entry.id} type="button" role="tab" id={`products-tab-${entry.id}`} aria-controls={entry.panel}
        aria-selected={tab === entry.id} onClick={() => setTab(entry.id)}>
        {entry.label} ({entry.count.toLocaleString("vi-VN")})
      </button>)}
    </div>
    <div className="dm-columns" data-tab={tab}>
      {items}
      {categories}
    </div>
  </>;
}
