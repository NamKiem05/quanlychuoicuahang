/** A rating out of five, as stars. */
export default function Stars({ value }: { value: number }) {
  return <span className="al-stars" role="img" aria-label={`${value} trên 5 sao`}>{[1, 2, 3, 4, 5].map((n) =>
    <svg key={n} viewBox="0 0 24 24" aria-hidden="true" data-off={n > value || undefined}><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z" /></svg>)}</span>;
}
