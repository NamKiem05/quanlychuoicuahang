import type { ReactNode } from "react";

/** A card of the settings page: title, one line under it, content. */
export function SettingCard({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return <section className="ui-card">
    <div className="ui-card-head"><div><h2>{title}</h2>{note && <p>{note}</p>}</div></div>
    {children}
  </section>;
}

/** Shown when a tab's settings cannot be read. */
export function SettingError({ children }: { children: ReactNode }) {
  return <p className="ui-alert ui-alert-danger" role="alert">{children}</p>;
}

/** On/off switch sent with the form as a checkbox. */
export function SettingSwitch({ name, checked, title, note }: { name: string; checked: boolean; title: string; note: string }) {
  return <label className="ui-switch"><input type="checkbox" role="switch" name={name} defaultChecked={checked} /><i aria-hidden="true" /><span>{title}<small>{note}</small></span></label>;
}

/** Things GrowDesk does not do yet, listed so nobody looks for the switch. */
export function NotBuilt({ items }: { items: string[] }) {
  return <ul className="al-rows">{items.map((item) => <li key={item}><div>{item}</div><div><span className="ui-badge">Chưa tích hợp</span></div></li>)}</ul>;
}

/** An address to copy into another service. */
export function SettingUrl({ label, url }: { label: string; url: string | null }) {
  return <div><dt>{label}</dt><dd>{url ? <code className="al-code">{url}</code> : "Chưa có, cần đặt NEXT_PUBLIC_APP_URL"}</dd></div>;
}
