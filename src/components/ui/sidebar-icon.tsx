const paths = {
  bell: "M5 16l2-3V9a5 5 0 0 1 10 0v4l2 3v1H5z M10 20a2 2 0 0 0 4 0",
  chart: "M3 3v18h18 M7 17v-5 M12 17V8 M17 17V5",
  pulse: "M2 12h5l3-8 4 16 3-8h5",
  box: "m12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5",
  qr: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h3v3h-3z M18 18h3v3h-3z M14 20h1 M20 14v1 M6 6h1v1H6z M17 6h1v1h-1z M6 17h1v1H6z",
  warehouse: "M2 21V8l10-6 10 6v13z M6 21V11h12v10 M6 15h12 M6 18h12",
  folders: "M3 7V4h6l2 2h9 M2 9h8l2 2h10l-2 9H2z",
  pages: "M7 2h8l4 4v12H7z M15 2v5h4 M4 6v15h12 M10 11h6 M10 14h5",
  layers: "m12 3 10 5-10 5L2 8z M2 12l10 5 10-5 M2 16l10 5 10-5",
  history: "M3 10a9 9 0 1 1 1 7 M3 4v6h6 M12 7v5l4 2",
  brush: "m10 13 8-10q2-2 3 0l-8 12z M10 14q-5-1-5 4 0 2-3 3 9 2 11-5",
  components: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z m14.5-1 4.5 4.5-4.5 4.5-4.5-4.5z",
  key: "M14 4a5 5 0 1 1-1 8l-8 8H2v-3l8-8a5 5 0 0 1 4-5z M16 7h.01",
  headset: "M4 14v-3a8 8 0 0 1 16 0v6q0 4-5 4h-3 M4 12h3v6H4z M17 12h3v6h-3z",
  database: "M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0 M3 6v12a9 3 0 0 0 18 0V6 M3 12a9 3 0 0 0 18 0",
  calendar: "M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18 M8 15l3 3 5-6",
  image: "M3 4h18v16H3z M4 18l6-7 4 4 3-3 4 5 M16 8h.01",
  returns: "M9 5l-6 6 6 6 M3 11h11a6 6 0 0 1 6 6v2",
  bag: "M4 8h16l1 13H3z M8 9V6a4 4 0 0 1 8 0v3",
  lock: "M6 10h12v11H6z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3",
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  store: "M3 10v11h18V10 M2 10l2-6h16l2 6 M2 10c0 3 5 3 5 0 0 3 5 3 5 0 0 3 5 3 5 0 0 3 5 3 5 0 M9 21v-5h6v5",
  accounts: "M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2",
  admins: "M12 22s7-3.5 7-10V5l-7-3-7 3v7c0 6.5 7 10 7 10z M9 12l2 2 4-4",
  domains: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M2 12h20 M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z",
  orders: "M5 3h14v18l-3-2-4 2-4-2-3 2z M8 8h8 M8 12h8 M8 16h3",
  kitchen: "M6 14a4 4 0 1 1 1.6-7.7 5 5 0 0 1 8.8 0A4 4 0 1 1 18 14v6H6z M6 17h12",
  support: "M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.5-3A8.5 8.5 0 1 1 21 11.5z M8 12h.01 M12 12h.01 M16 12h.01",
  reviews: "m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z",
  menu: "M4 3v5a3 3 0 0 0 6 0V3 M7 3v18 M20 3c-3 1-5 5-5 9h5 M20 3v18",
  promotions: "M3 4h8l10 10-7 7L3 10z M7.5 7.5h.01",
  appearance: "M3 4h18v16H3z M3 9h18 M9 9v11",
  settings: "M4 7h7m4 0h5 M4 17h3m4 0h9 M15 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0z M11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  search: "M15.5 10a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z M14 14l5 5",
  cart: "M2 3h3l2.4 11h10.8L21 6H6 M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z M17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  delivery: "M2 4h12v13H2z M14 8h4l4 4v5h-8 M8 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z M20 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  payment: "M3 5h18v14H3z M3 10h18 M6 15h4",
  // Theme editor: page sections, canvas actions and devices.
  layoutTop: "M3 4h18v16H3z M3 9h18",
  layoutBottom: "M3 4h18v16H3z M3 15h18",
  columns: "M3 4h18v16H3z M15 4v16",
  text: "M5 6V4h14v2 M12 4v16 M9 20h6",
  megaphone: "M3 10v4h4l7 4V6l-7 4z M17 9a4 4 0 0 1 0 6 M7 14l1 6h3l-1-5",
  plus: "M12 5v14 M5 12h14",
  copy: "M8 8h12v12H8z M16 8V4H4v12h4",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  eyeOff: "M3 3l18 18 M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.8 M6.4 6.4C3.6 8.2 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 4.3-1 M9.9 9.9a3 3 0 0 0 4.2 4.2",
  arrowUp: "M12 19V5 M6 11l6-6 6 6",
  arrowDown: "M12 5v14 M6 13l6 6 6-6",
  arrowLeft: "M19 12H5 M11 6l-6 6 6 6",
  undo: "M9 14L4 9l5-5 M4 9h11a5 5 0 0 1 0 10h-3",
  redo: "M15 14l5-5-5-5 M20 9H9a5 5 0 0 0 0 10h3",
  desktop: "M3 4h18v12H3z M8 20h8 M12 16v4",
  tablet: "M5 3h14v18H5z M11 18h2",
  mobile: "M7 2h10v20H7z M11 18h2",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M12 11v6 M12 7h.01",
  close: "M6 6l12 12 M18 6L6 18",
  chevronDown: "M6 9l6 6 6-6",
  bellOff: "M8.5 5A5 5 0 0 1 17 9v4l2 3 M15 17H5v-1l2-3V9 M10 20a2 2 0 0 0 4 0 M3 3l18 18",
  // Account menus
  logout: "M9 21H4V3h5 M16 17l5-5-5-5 M21 12H9",
  mail: "M3 5h18v14H3z M3 6l9 7 9-7",
  swap: "M4 8h14l-4-4 M20 16H6l4 4",
  // Storefront info row
  shield: "M12 2 4 5v6c0 5 3.5 9 8 11 4.5-2 8-6 8-11V5z M8.5 12l2.5 2.5 4.5-5",
  gift: "M3 8h18v4H3z M5 12h14v9H5z M12 8v13 M12 8H8.5a2.5 2.5 0 1 1 0-5C11 3 12 8 12 8z M12 8h3.5a2.5 2.5 0 1 0 0-5C13 3 12 8 12 8z",
};

export type SidebarIconName = keyof typeof paths;

export default function SidebarIcon({ name }: { name: SidebarIconName }) {
  return (
    <svg className="admin-sidebar-icon" aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
