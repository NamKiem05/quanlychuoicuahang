"use client";

import { useId, useRef, useState } from "react";
import { Icon } from "../landing-icons";
import { AppFrame, demoViews, MenuScreen, OrdersScreen, OverviewScreen, PhoneSignals, ProfitScreen, StockScreen } from "./mock-screens";
import OrderBoard from "./order-board";

const screens = [<OverviewScreen key="0" />, <OrdersScreen key="1"><OrderBoard live /></OrdersScreen>, <MenuScreen key="2" />, <StockScreen key="3" />, <ProfitScreen key="4" />];

/** The dashboard to try: its own menu is the tab list, and the order screen reacts to its buttons. */
export default function ProductDemo() {
  const [active, setActive] = useState(1);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();

  function choose(index: number) {
    setActive(index);
    const tab = tabs.current[index];
    const list = tab?.parentElement;
    // Narrow pages: the menu is a row that scrolls sideways; keep the chosen tab in the middle without moving the page.
    if (tab && list) list.scrollTo({ left: tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
  }

  const menu = <div className="ld-tabs" role="tablist" aria-label="Khu vực quản lý">
    {demoViews.map(({ title, icon }, index) => <button key={title} id={`${id}-tab-${index}`} ref={(node) => { tabs.current[index] = node; }}
      className="mk-menu" type="button" role="tab" aria-selected={active === index} aria-controls={`${id}-panel`} tabIndex={active === index ? 0 : -1}
      onClick={() => choose(index)}
      onKeyDown={(event) => {
        const last = demoViews.length - 1;
        const next = { ArrowDown: index === last ? 0 : index + 1, ArrowUp: index === 0 ? last : index - 1, Home: 0, End: last }[
          event.key === "ArrowRight" ? "ArrowDown" : event.key === "ArrowLeft" ? "ArrowUp" : event.key];
        if (next === undefined) return;
        event.preventDefault();
        choose(next);
        tabs.current[next]?.focus({ preventScroll: true });
      }}><Icon name={icon} size={16} />
      {/* The tab bar on phones has room for one short word. */}
      {title === "Kho nguyên liệu" ? <span>Kho<span className="ld-tab-rest"> nguyên liệu</span></span> : title}</button>)}
  </div>;

  // A monitor on its stand; on phones the same frame is the phone in the reader's hand.
  return <><div className="ld-desk-screen">
    <div className="mk-phone-status" aria-hidden="true"><b>11:46</b><i /><PhoneSignals /></div>
    <div className="ld-demo mk-fit"><AppFrame view={active} menu={menu}>
      <div className="ld-demo-screen" key={active} id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${active}`} tabIndex={0}>{screens[active]}</div>
    </AppFrame></div>
  </div><div className="mk-stand" aria-hidden="true" /></>;
}
