import { Fragment, type ReactNode } from "react";
import { legalHeadingLevels, safeLegalHref, type LegalDoc, type LegalMark, type LegalNode } from "./content";

/**
 * Draws a legal document body as React elements. Only whitelisted nodes become elements; anything
 * else renders nothing, text is escaped by React and links are re-checked, so content read from the
 * database never reaches the page as markup. Used by the public pages and the admin preview.
 */
export function LegalRichText({ doc }: { doc: LegalDoc | undefined }) {
  return <>{renderChildren(doc?.content, "n")}</>;
}

function renderChildren(nodes: LegalNode[] | undefined, prefix: string): ReactNode[] {
  return (nodes ?? []).map((node, index) => renderNode(node, `${prefix}-${index}`));
}

function cellSpan(node: LegalNode) {
  const colSpan = node.attrs?.colspan;
  const rowSpan = node.attrs?.rowspan;
  return {
    colSpan: Number.isInteger(colSpan) && colSpan! > 1 && colSpan! <= 20 ? colSpan : undefined,
    rowSpan: Number.isInteger(rowSpan) && rowSpan! > 1 && rowSpan! <= 20 ? rowSpan : undefined,
  };
}

function renderNode(node: LegalNode, key: string): ReactNode {
  const children = () => renderChildren(node.content, key);
  switch (node.type) {
    case "paragraph": return <p key={key}>{children()}</p>;
    case "heading": {
      const level = legalHeadingLevels.includes(node.attrs?.level as 3 | 4) ? node.attrs!.level : 3;
      return level === 4 ? <h4 key={key}>{children()}</h4> : <h3 key={key}>{children()}</h3>;
    }
    case "bulletList": return <ul key={key}>{children()}</ul>;
    case "orderedList": {
      const start = node.attrs?.start;
      return <ol key={key} start={Number.isInteger(start) && start! > 1 && start! <= 1000 ? start : undefined}>{children()}</ol>;
    }
    case "listItem": return <li key={key}>{children()}</li>;
    case "blockquote": return <blockquote key={key}>{children()}</blockquote>;
    case "horizontalRule": return <hr key={key} />;
    case "hardBreak": return <br key={key} />;
    case "table": return <div className="legal-table-wrap" key={key}><table><tbody>{children()}</tbody></table></div>;
    case "tableRow": return <tr key={key}>{children()}</tr>;
    case "tableHeader": return <th key={key} scope="col" {...cellSpan(node)}>{children()}</th>;
    case "tableCell": return <td key={key} {...cellSpan(node)}>{children()}</td>;
    case "text": return typeof node.text === "string" ? renderText(node.text, node.marks, key) : null;
    default: return null;
  }
}

function renderText(text: string, marks: LegalMark[] | undefined, key: string): ReactNode {
  let element: ReactNode = text;
  let href: string | null = null;
  for (const mark of marks ?? []) {
    if (mark.type === "bold") element = <strong>{element}</strong>;
    else if (mark.type === "italic") element = <em>{element}</em>;
    else if (mark.type === "underline") element = <u>{element}</u>;
    else if (mark.type === "link") href = safeLegalHref(mark.attrs?.href);
  }
  if (!href) return <Fragment key={key}>{element}</Fragment>;
  const external = /^https?:/i.test(href);
  return external
    ? <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow">{element}</a>
    : <a key={key} href={href}>{element}</a>;
}
