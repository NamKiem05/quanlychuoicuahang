import { diffWords, type Change } from "diff";
import { legalDocText, type LegalContent } from "./content";

/*
 * Compares two versions section by section. Sections are matched by their anchor id, so a renamed
 * or moved section is still compared with itself; the text of each section is compared word by word.
 */

export type LegalTextChange = Pick<Change, "value" | "added" | "removed">;

export type LegalSectionComparison = {
  id: string;
  title: string;
  status: "added" | "removed" | "changed" | "unchanged";
  moved: boolean;
  titleChanges: LegalTextChange[] | null;
  bodyChanges: LegalTextChange[];
};

export type LegalComparison = {
  intro: LegalTextChange[] | null;
  sections: LegalSectionComparison[];
  counts: { added: number; removed: number; changed: number; unchanged: number };
};

const changes = (before: string, after: string): LegalTextChange[] =>
  diffWords(before, after).map(({ value, added, removed }) => ({ value, added, removed }));

const hasChanges = (list: LegalTextChange[]) => list.some((part) => part.added || part.removed);

export function compareLegalContent(before: LegalContent, after: LegalContent): LegalComparison {
  const oldById = new Map(before.sections.map((section, index) => [section.id, { section, index }]));
  const newIds = new Set(after.sections.map((section) => section.id));
  const sections: LegalSectionComparison[] = [];

  for (const section of after.sections) {
    const old = oldById.get(section.id);
    const body = changes(old ? legalDocText(old.section.body) : "", legalDocText(section.body));
    if (!old) {
      sections.push({ id: section.id, title: section.title, status: "added", moved: false, titleChanges: null, bodyChanges: body });
      continue;
    }
    const titleChanges = old.section.title === section.title ? null : changes(old.section.title, section.title);
    const changed = Boolean(titleChanges) || hasChanges(body);
    sections.push({
      id: section.id,
      title: section.title,
      status: changed ? "changed" : "unchanged",
      moved: false,
      titleChanges,
      bodyChanges: body,
    });
  }

  // Removed sections are listed where they used to be, relative to the sections that remain.
  before.sections.forEach((section, index) => {
    if (newIds.has(section.id)) return;
    const removed: LegalSectionComparison = {
      id: section.id, title: section.title, status: "removed", moved: false, titleChanges: null,
      bodyChanges: changes(legalDocText(section.body), ""),
    };
    const nextKept = before.sections.slice(index + 1).find((later) => newIds.has(later.id));
    const at = nextKept ? sections.findIndex((item) => item.id === nextKept.id) : -1;
    if (at < 0) sections.push(removed);
    else sections.splice(at, 0, removed);
  });

  // Positions among the sections both versions share, so one insertion does not mark the rest as moved.
  const oldOrder = before.sections.filter((section) => newIds.has(section.id)).map((section) => section.id);
  const newOrder = after.sections.filter((section) => oldById.has(section.id)).map((section) => section.id);
  for (const item of sections) {
    if (item.status === "added" || item.status === "removed") continue;
    item.moved = oldOrder.indexOf(item.id) !== newOrder.indexOf(item.id);
    if (item.moved && item.status === "unchanged") item.status = "changed";
  }

  const introBefore = legalDocText(before.intro);
  const introAfter = legalDocText(after.intro);
  const counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };
  for (const item of sections) counts[item.status] += 1;
  return { intro: introBefore === introAfter ? null : changes(introBefore, introAfter), sections, counts };
}
