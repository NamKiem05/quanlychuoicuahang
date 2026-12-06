/** Line icons of the cash shift page (stroke follows the text colour). */
const paths = {
  counter: "M5 3h14v18H5z M8 7h8v3H8z M8 13h2 M12 13h2 M16 13v5 M8 17h2 M12 17h2",
  bag: "M5 8h14l-1 13H6z M9 8V6a3 3 0 0 1 6 0v2",
  coins: "M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z M4 7v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7 M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5",
  card: "M3 6h18v12H3z M3 10h18 M7 15h4",
  cash: "M2 6h20v12H2z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 9v.01 M18 15v.01",
  chart: "M4 20V10 M10 20V4 M16 20v-7 M22 20H2",
  list: "M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2",
} as const;

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

export function CounterIcon() {
  return <Icon name="counter" />;
}
