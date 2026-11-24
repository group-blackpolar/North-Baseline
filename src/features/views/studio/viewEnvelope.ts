// Portable JSON envelope of a view (T-104): export the document of a page and import it back as a DRAFT.
// Pure and framework-free (unit-tested with `node --test`). CORECROW stays the authority: an imported document is only ever
// applied to the editor's draft (undoable, never published) and the server validates it again when it is saved.
import type { PanelDocument } from '@/lib/northAdmin';
import { validateStructure } from './documentOps.ts';
import { definitionOf } from './registry.ts';

export const ENVELOPE_FORMAT = 'north.view';
export const ENVELOPE_VERSION = 1;
/** Hard limits for pasted/uploaded text (bytes of text, nesting depth). The server enforces its own limits as well. */
export const MAX_ENVELOPE_CHARS = 1_000_000;
export const MAX_DEPTH = 40;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface ViewEnvelope {
  format: typeof ENVELOPE_FORMAT;
  formatVersion: number;
  metadata: { name?: string; source: 'draft' | 'published' };
  /** Logical dependencies of the document: analytics binding ids it references. No data, no secrets, no user or permission ids. */
  dependencies: { bindingIds: string[] };
  document: PanelDocument;
}

export type ImportIssueCode =
  | 'TOO_LARGE' | 'INVALID_JSON' | 'TOO_DEEP' | 'FORBIDDEN_KEY' | 'WRONG_FORMAT' | 'UNSUPPORTED_VERSION' | 'INVALID_DOCUMENT'
  | 'UNKNOWN_TYPE' | 'BAD_LAYOUT' | 'UNSAFE_CONTENT' | 'DUPLICATE_ID' | 'TOO_MANY_SECTIONS' | 'TOO_MANY_COMPONENTS' | 'GEOMETRY';
export interface ImportIssue { code: ImportIssueCode; path?: string }
export interface ImportResult { ok: boolean; issues: ImportIssue[]; document: PanelDocument | null; missingBindings: string[] }

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Binding ids referenced by a document (any `sourceId` of a binding reference). */
export function bindingIdsOf(doc: PanelDocument): string[] {
  const ids = new Set<string>();
  for (const section of doc.sections) for (const component of section.components)
    for (const reference of Object.values(component.bindings ?? {})) if (isObject(reference) && typeof reference.sourceId === 'string') ids.add(reference.sourceId);
  return [...ids].sort();
}

export function buildEnvelope(document: PanelDocument, meta: { name?: string; source: 'draft' | 'published' }): ViewEnvelope {
  return { format: ENVELOPE_FORMAT, formatVersion: ENVELOPE_VERSION, metadata: meta, dependencies: { bindingIds: bindingIdsOf(document) }, document };
}

function walk(value: unknown, depth: number, issues: ImportIssue[], path: string): void {
  if (issues.length >= 20) return;
  if (depth > MAX_DEPTH) { issues.push({ code: 'TOO_DEEP', path }); return; }
  if (Array.isArray(value)) { value.forEach((item, index) => walk(item, depth + 1, issues, `${path}[${index}]`)); return; }
  if (isObject(value)) for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) { issues.push({ code: 'FORBIDDEN_KEY', path: `${path}.${key}` }); continue; }
    walk(item, depth + 1, issues, `${path}.${key}`);
  }
}

const cellOk = (cell: unknown) => isObject(cell) && [cell.x, cell.y, cell.w, cell.h].every((n) => Number.isInteger(n))
  && (cell.x as number) >= 0 && (cell.y as number) >= 0 && (cell.w as number) >= 1 && (cell.w as number) <= 12 && (cell.x as number) + (cell.w as number) <= 12 && (cell.h as number) >= 1 && (cell.h as number) <= 100;

/**
 * Dry run of an import: parses, applies limits, checks the envelope and the document, lists the bindings that do not exist in the
 * target page. Never throws; `ok` is false when anything must block the import. `isUnsafe` lets the caller plug the shared content scan.
 */
export function parseEnvelope(text: string, options: { availableBindingIds: ReadonlyArray<string>; isUnsafe?: (value: unknown) => boolean }): ImportResult {
  const fail = (issues: ImportIssue[]): ImportResult => ({ ok: false, issues, document: null, missingBindings: [] });
  if (text.length > MAX_ENVELOPE_CHARS) return fail([{ code: 'TOO_LARGE' }]);
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return fail([{ code: 'INVALID_JSON' }]); }
  const issues: ImportIssue[] = [];
  walk(parsed, 0, issues, '$');
  if (issues.length) return fail(issues);
  if (!isObject(parsed) || parsed.format !== ENVELOPE_FORMAT) return fail([{ code: 'WRONG_FORMAT' }]);
  if (typeof parsed.formatVersion !== 'number' || parsed.formatVersion > ENVELOPE_VERSION || parsed.formatVersion < 1) return fail([{ code: 'UNSUPPORTED_VERSION' }]);
  const document = parsed.document;
  if (!isObject(document) || document.schemaVersion !== 1 || !Array.isArray(document.sections) || typeof document.defaultLocale !== 'string') return fail([{ code: 'INVALID_DOCUMENT' }]);
  const doc = document as unknown as PanelDocument;
  for (const [s, section] of doc.sections.entries()) {
    if (!isObject(section) || !Array.isArray(section.components) || !isObject(section.layout)) return fail([{ code: 'INVALID_DOCUMENT', path: `sections[${s}]` }]);
    for (const [c, component] of section.components.entries()) {
      const at = `sections[${s}].components[${c}]`;
      if (!isObject(component) || typeof component.id !== 'string' || typeof component.type !== 'string' || !isObject(component.layout)) { issues.push({ code: 'INVALID_DOCUMENT', path: at }); continue; }
      if (!definitionOf(component.type)) issues.push({ code: 'UNKNOWN_TYPE', path: `${at}.type` });
      for (const device of ['desktop', 'tablet', 'mobile']) if (!cellOk((component.layout as Json)[device])) issues.push({ code: 'BAD_LAYOUT', path: `${at}.layout.${device}` });
    }
  }
  if (options.isUnsafe?.(doc)) issues.push({ code: 'UNSAFE_CONTENT' });
  if (!issues.length) for (const issue of validateStructure(doc)) issues.push({ code: issue.code, path: issue.componentId ?? issue.sectionId });
  const available = new Set(options.availableBindingIds);
  const missingBindings = bindingIdsOf(doc).filter((id) => !available.has(id));
  return { ok: issues.length === 0, issues, document: issues.length ? null : doc, missingBindings };
}

/** Removes references to bindings the target page does not have (explicit option of the import; the widgets then show their empty state). */
export function stripMissingBindings(doc: PanelDocument, availableBindingIds: ReadonlyArray<string>): PanelDocument {
  const available = new Set(availableBindingIds);
  return {
    ...doc,
    sections: doc.sections.map((section) => ({
      ...section,
      components: section.components.map((component) => ({
        ...component,
        bindings: Object.fromEntries(Object.entries(component.bindings ?? {}).filter(([, reference]) => !(isObject(reference) && typeof reference.sourceId === 'string' && !available.has(reference.sourceId)))) as typeof component.bindings,
      })),
    })),
  };
}

/** Canonical text of a document (sorted keys) to compare a round trip semantically, ignoring key order. */
export function canonical(value: unknown): string {
  const sort = (item: unknown): unknown => Array.isArray(item) ? item.map(sort) : isObject(item) ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, sort(item[key])])) : item;
  return JSON.stringify(sort(value));
}
