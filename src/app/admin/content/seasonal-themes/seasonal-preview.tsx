import type { CSSProperties } from "react";
import SeasonEffects from "@/components/seasonal/season-effects";
import { readableOn, seasonalColorLabels, type SeasonalColorKey, type SeasonalConfig, type SeasonalImageKey } from "@/lib/seasonal-themes";

export type PreviewImages = Partial<Record<SeasonalImageKey, string | null>>;

/** The theme's colours as CSS variables, each falling back to the app's own colour. */
function colorVars(colors: SeasonalConfig["colors"]): CSSProperties {
  const vars: Record<string, string> = {};
  for (const key of Object.keys(seasonalColorLabels) as SeasonalColorKey[]) {
    vars[`--sp-${key}`] = colors?.[key] ?? seasonalColorLabels[key].fallback;
  }
  vars["--sp-on-accent"] = readableOn(vars["--sp-accent"]);
  return vars as CSSProperties;
}

const stores = [
  { name: "Cơm tấm Phúc Lộc", meta: "4.8 ★ · 1,2 km · 20 phút", tag: "Giảm 20%" },
  { name: "Trà sữa Mây", meta: "4.6 ★ · 0,8 km · 15 phút", tag: "Freeship" },
];
const dishes = ["Bánh chưng", "Gà luộc lá chanh", "Nem rán", "Canh măng"];

/**
 * A mock of the surfaces the theme reaches: the GrowFood app home (mobile) or a store website
 * (desktop). It shows layout and colours only; real data stays on the real pages.
 */
export default function SeasonalPreview({ config, images, device, storeName = "Quán của bạn" }: {
  config: SeasonalConfig; images: PreviewImages; device: "mobile" | "desktop"; storeName?: string;
}) {
  const style = colorVars(config.colors);
  const headerStyle = images.background ? { backgroundImage: `url("${images.background}")` } : undefined;
  const banner = images.banner
    // eslint-disable-next-line @next/next/no-img-element -- A local file or a storage URL picked in the editor.
    ? <img src={images.banner} alt="" />
    : <span>Banner trang chủ</span>;
  // eslint-disable-next-line @next/next/no-img-element -- As above.
  const decoration = images.decoration ? <img className="sp-decoration" src={images.decoration} alt="" /> : null;
  // eslint-disable-next-line @next/next/no-img-element -- As above.
  const logo = images.logo ? <img className="sp-logo" src={images.logo} alt="" /> : <span className="sp-logo sp-logo-default">G</span>;
  // eslint-disable-next-line @next/next/no-img-element -- As above.
  const icon = images.icon ? <img className="sp-icon" src={images.icon} alt="" /> : null;
  // App decorations (mobile only): the same places the GrowFood home page puts them.
  const badge = images.section_badge ?? images.section_badge_2 ?? images.section_badge_3;
  const sectionTitle = (title: string) => badge
    ? <div className="sp-band">
      {images.edge ? <span className="sp-edge" style={{ backgroundImage: `url("${images.edge}")` }} /> : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- As above. */}
      <img className="sp-badge" src={badge} alt="" /><b>{title}</b><small>Xem thêm ›</small>
    </div>
    : <h4>{title}</h4>;

  if (device === "desktop") {
    return <div className="sp-desktop" style={style}>
      <div className="sp-browser"><i /><i /><i /><span>growdesk.vn/quan-cua-ban</span></div>
      <div className="sp-site">
        <header className="sp-site-header" style={headerStyle}>
          {logo}<b>{storeName}</b>
          <nav><span>Thực đơn</span><span>Về quán</span><span>Liên hệ</span></nav>
          <span className="sp-cart">Giỏ hàng <em>2</em></span>
          {decoration}
        </header>
        <div className="sp-site-banner">{banner}{config.greeting ? <p>{icon}{config.greeting}</p> : null}</div>
        <div className="sp-site-grid">
          {dishes.map((dish, index) => <article key={dish}>
            <span className="sp-thumb" />
            <b>{dish}</b><small>{(45 + index * 10).toLocaleString("vi-VN")}.000 ₫</small>
            <button type="button" tabIndex={-1}>Thêm vào giỏ</button>
          </article>)}
        </div>
        <footer>© {storeName}</footer>
        <SeasonEffects effects={config.effects} loop />
      </div>
    </div>;
  }

  return <div className="sp-phone" style={style}>
    <div className="sp-screen">
      <header className="sp-header" style={headerStyle}>
        <div className="sp-header-top">{logo}<div><small>Giao đến</small><b>Quận 1, TP.HCM</b></div></div>
        <p className="sp-greeting">{icon}{config.greeting || "Hôm nay ăn gì?"}</p>
        <span className="sp-search">Tìm món, tìm quán…</span>
        {decoration}
      </header>
      {/* eslint-disable-next-line @next/next/no-img-element -- As above. */}
      {images.scene ? <div className="sp-scene"><img src={images.scene} alt="" /></div> : null}
      <div className="sp-banner">{banner}</div>
      <div className="sp-chips">{["Cơm", "Bún phở", "Trà sữa", "Ăn vặt"].map((chip, index) =>
        <span key={chip} data-active={index === 0 || undefined}>{chip}</span>)}</div>
      {sectionTitle("Quán gần bạn")}
      {stores.map((store) => <article className="sp-store" key={store.name}>
        <span className="sp-thumb" />
        <div><b>{store.name}</b><small>{store.meta}</small><em>{store.tag}</em></div>
      </article>)}
      {/* eslint-disable-next-line @next/next/no-img-element -- As above. */}
      {images.divider ? <img className="sp-divider" src={images.divider} alt="" /> : null}
      <button type="button" className="sp-button" tabIndex={-1}>Đặt món ngay</button>
      <nav className="sp-tabs">{/* eslint-disable-next-line @next/next/no-img-element -- As above. */}
        {images.tabbar ? <img className="sp-tabbar" src={images.tabbar} alt="" /> : null}{["Trang chủ", "Khám phá", "Đơn hàng", "Tài khoản"].map((tab, index) =>
        <span key={tab} data-active={index === 0 || undefined}><i />{tab}</span>)}</nav>
      <SeasonEffects effects={config.effects} loop />
    </div>
  </div>;
}
