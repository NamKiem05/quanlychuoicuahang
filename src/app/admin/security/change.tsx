/** One changed value: its name, the old value crossed out, then the new one. */
export default function Change({ line }: { line: { label: string; from: string | null; to: string } }) {
  return <span className="sc-change"><span>{line.label}:</span> {line.from !== null && <><del><span className="sr-only">trước </span>{line.from}</del> </>}<ins><span className="sr-only">{line.from !== null ? "sau " : ""}</span>{line.to}</ins></span>;
}
