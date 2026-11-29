import type { ThemeBlock } from "./theme-pages";

export type PropertyValue = string | number | boolean;
export type PropertyTab = "content" | "design" | "advanced";
export type PropertyContext = { block: ThemeBlock; device: "desktop" | "mobile"; canEdit: boolean };

type PropertyControl =
  | { kind: "text" | "textarea" | "link"; max: number }
  | { kind: "number" | "size"; min: number; max: number; unit?: string }
  | { kind: "select" | "alignment"; options: Readonly<Record<string, string>> }
  | { kind: "boolean" | "color" | "image" };

type PropertyStorage =
  | { path: readonly string[] }
  | {
    read: (context: PropertyContext) => PropertyValue | undefined;
    write: (context: PropertyContext, value: PropertyValue | undefined) => ThemeBlock;
  };

export type PropertyField = {
  id: string;
  label: string;
  help?: string;
  control: PropertyControl;
  validate: (value: unknown) => boolean;
  defaultValue?: PropertyValue | ((context: PropertyContext) => PropertyValue | undefined);
  storage: PropertyStorage;
  reset: "remove" | "default" | "none";
  access?: "edit" | "read";
  available?: (context: PropertyContext) => boolean;
};

export type PropertyNode = {
  id: string;
  kind: "component" | "container" | "element";
  label: string;
  access?: "edit" | "read";
  groups: readonly { id: string; label: string; tab: PropertyTab; fields: readonly PropertyField[] }[];
  children?: readonly PropertyNode[];
};

export type ComponentPropertySchema = {
  type: string;
  version: number;
  metadata: { label: string; source: "system" };
  root: PropertyNode;
};

export type SelectionPath = { pageId: string; blockId: string; trail: readonly string[] };
export type PropertyChange = { kind: "set"; value: unknown } | { kind: "reset" };
