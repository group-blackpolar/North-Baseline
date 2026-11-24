// Pure, immutable operations on a panel document. The Studio never mutates a document in place; every gesture is
// one of these functions, which makes undo/redo a matter of keeping snapshots. Nothing here talks to the network and
// nothing produces a value CORECROW's strict schema would refuse for structural reasons (geometry, ids, ordering).
// Framework-free and unit-tested with `node --test`.

import type { PanelDocument, ResponsiveLayout } from '@/lib/northAdmin';
import { appendCell, placeItem, readingOrder, resolvePlacement, type Cell, type GridItem } from './grid.ts';
import { DEVICES, defaultSizes, type Device } from './registry.ts';

export type Section = PanelDocument['sections'][number];
export type Component = Section['components'][number];

export const MAX_SECTIONS = 50;
export const MAX_COMPONENTS_PER_SECTION = 200;

export const makeId = (): string => globalThis.crypto.randomUUID();

const reindexSections = (sections: Section[]): Section[] => sections.map((section, order) => ({ ...section, order }));

/** `order` follows desktop reading order so assistive technology and the mobile stack read the page top-to-bottom. */
function normalizeOrder(section: Section): Section {
  const sorted = readingOrder(section.components, (component) => component.layout.desktop);
  return { ...section, components: sorted.map((component, order) => (component.order === order ? component : { ...component, order })) };
}

const mapSection = (doc: PanelDocument, sectionId: string, fn: (section: Section) => Section): PanelDocument => {
  let touched = false;
  const sections = doc.sections.map((section) => {
    if (section.id !== sectionId) return section;
    touched = true;
    return fn(section);
  });
  return touched ? { ...doc, sections } : doc;
};

export function findComponent(doc: PanelDocument, componentId: string): { section: Section; component: Component } | null {
  for (const section of doc.sections) {
    const component = section.components.find((item) => item.id === componentId);
    if (component) return { section, component };
  }
  return null;
}

export function newSection(): Section {
  // Fixed 32px rows (desktop): sizes no longer depend on the content of neighbours, so moving or deleting a widget never stretches or shrinks the others.
  return { id: makeId(), order: 0, layout: { variant: 'grid', gap: 'md', rowHeight: 32 }, components: [] };
}

export function addSection(doc: PanelDocument, index?: number): { doc: PanelDocument; sectionId: string } | null {
  if (doc.sections.length >= MAX_SECTIONS) return null;
  const section = newSection();
  const sections = [...doc.sections];
  sections.splice(index ?? sections.length, 0, section);
  return { doc: { ...doc, sections: reindexSections(sections) }, sectionId: section.id };
}

export function removeSection(doc: PanelDocument, sectionId: string): PanelDocument {
  return { ...doc, sections: reindexSections(doc.sections.filter((section) => section.id !== sectionId)) };
}

export function moveSection(doc: PanelDocument, sectionId: string, direction: -1 | 1): PanelDocument {
  const index = doc.sections.findIndex((section) => section.id === sectionId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= doc.sections.length) return doc;
  const sections = [...doc.sections];
  const [moved] = sections.splice(index, 1);
  sections.splice(target, 0, moved!);
  return { ...doc, sections: reindexSections(sections) };
}

export function duplicateSection(doc: PanelDocument, sectionId: string): { doc: PanelDocument; sectionId: string } | null {
  const index = doc.sections.findIndex((section) => section.id === sectionId);
  const source = doc.sections[index];
  if (!source || doc.sections.length >= MAX_SECTIONS) return null;
  const copy: Section = {
    ...source,
    id: makeId(),
    components: source.components.map((component) => cloneComponent(component)),
  };
  const sections = [...doc.sections];
  sections.splice(index + 1, 0, copy);
  return { doc: { ...doc, sections: reindexSections(sections) }, sectionId: copy.id };
}

export function setSectionLayout(doc: PanelDocument, sectionId: string, patch: Partial<Section['layout']>): PanelDocument {
  return mapSection(doc, sectionId, (section) => ({ ...section, layout: { ...section.layout, ...patch } }));
}

export function setSectionName(doc: PanelDocument, sectionId: string, locale: string, name: string): PanelDocument {
  return mapSection(doc, sectionId, (section) => {
    const next = { ...(section.name ?? {}) };
    // CORECROW rejects empty localized strings, so clearing a name removes the entry instead of storing "".
    if (name.trim()) next[locale] = name; else delete next[locale];
    const { name: _previous, ...rest } = section;
    return Object.keys(next).length ? { ...rest, name: next } : rest;
  });
}

function positions(section: Section, device: Device): GridItem[] {
  return section.components.map((component) => ({ id: component.id, ...component.layout[device] }));
}

// ── panel_group: shows sibling components of the same section, all at once or behind tabs ──
export const PANEL_GROUP_MIN = 2;
export const PANEL_GROUP_MAX = 6;

/** Components of the section a panel group may show: any except other groups, and none already shown by a group. */
export function groupableComponents(section: Section, ownGroupId?: string): Component[] {
  const taken = new Set<string>();
  for (const component of section.components) {
    if (component.type !== 'panel_group' || component.id === ownGroupId) continue;
    for (const item of ((component.props.items as Array<{ componentId?: unknown }> | undefined) ?? [])) if (typeof item.componentId === 'string') taken.add(item.componentId);
  }
  return readingOrder(section.components, (component) => component.layout.desktop).filter((component) => component.type !== 'panel_group' && !taken.has(component.id));
}

function memberLabel(component: Component, locale: string): Record<string, string> {
  const props = component.props as Record<string, unknown>;
  for (const key of ['title', 'label', 'text']) {
    const value = props[key];
    if (value && typeof value === 'object') { const first = (value as Record<string, unknown>)[locale] ?? Object.values(value as Record<string, unknown>)[0]; if (typeof first === 'string' && first.trim()) return { [locale]: first.trim().slice(0, 80) }; }
  }
  return { [locale]: component.type.replace(/_/g, ' ') };
}

/** Items of a panel group built from the section's groupable components (the first `max`), or null when there are not enough. */
export function panelGroupItems(section: Section, locale: string, chosen?: ReadonlyArray<string>, ownGroupId?: string) {
  const pool = groupableComponents(section, ownGroupId);
  const picked = (chosen ? chosen.map((id) => pool.find((component) => component.id === id)).filter((component): component is Component => Boolean(component)) : pool).slice(0, PANEL_GROUP_MAX);
  return picked.length < PANEL_GROUP_MIN ? null : picked.map((component) => ({ componentId: component.id, label: memberLabel(component, locale) }));
}

export interface NewComponentInput { type: string; props: Record<string, unknown>; bindings?: Component['bindings'] }

/** Add at the bottom of a section (or of the first/new one) at the registry's default size for every breakpoint. */
export function addComponent(doc: PanelDocument, sectionId: string | null, input: NewComponentInput): { doc: PanelDocument; sectionId: string; componentId: string } | null {
  let working = doc;
  // A stale id (the selected section was just removed) must not turn "add" into a silent no-op: fall back to the first section.
  let targetId = (sectionId && doc.sections.some((item) => item.id === sectionId) ? sectionId : null) ?? doc.sections[0]?.id ?? null;
  if (!targetId) {
    const created = addSection(doc);
    if (!created) return null;
    working = created.doc;
    targetId = created.sectionId;
  }
  const section = working.sections.find((item) => item.id === targetId);
  if (!section || section.components.length >= MAX_COMPONENTS_PER_SECTION) return null;
  // A group only makes sense with real members: it is built from the section's own components (and refused when there are fewer than two).
  let props = input.props;
  if (input.type === 'panel_group') {
    const items = panelGroupItems(section, working.defaultLocale);
    if (!items) return null;
    props = { ...input.props, items };
  }
  const sizes = defaultSizes(input.type);
  const layout = Object.fromEntries(DEVICES.map((device) => [device, appendCell(positions(section, device), sizes[device].w, sizes[device].h)])) as ResponsiveLayout;
  const component: Component = {
    id: makeId(), type: input.type as Component['type'], schemaVersion: 1,
    props, bindings: input.bindings ?? {}, layout, order: section.components.length,
  };
  const next = mapSection(working, targetId, (current) => normalizeOrder({ ...current, components: [...current.components, component] }));
  return { doc: next, sectionId: targetId, componentId: component.id };
}

function cloneComponent(component: Component): Component {
  const props = JSON.parse(JSON.stringify(component.props)) as Record<string, unknown>;
  // List items carry their own ids; give the copy fresh ones so the two components never share identifiers.
  if (Array.isArray(props.items)) props.items = (props.items as Array<Record<string, unknown>>).map((item) => ({ ...item, id: makeId() }));
  return { ...component, id: makeId(), props, bindings: JSON.parse(JSON.stringify(component.bindings)) as Component['bindings'], layout: JSON.parse(JSON.stringify(component.layout)) as ResponsiveLayout };
}

export function duplicateComponent(doc: PanelDocument, componentId: string): { doc: PanelDocument; componentId: string } | null {
  const found = findComponent(doc, componentId);
  if (!found || found.section.components.length >= MAX_COMPONENTS_PER_SECTION) return null;
  const copy = cloneComponent(found.component);
  // The copy sits directly below the original on every breakpoint; the pass below pushes anything it collides with.
  for (const device of DEVICES) {
    const cell = found.component.layout[device];
    copy.layout[device] = { ...cell, y: cell.y + cell.h };
  }
  let section: Section = { ...found.section, components: [...found.section.components, copy] };
  for (const device of DEVICES) {
    const placed = placeItem(positions(section, device), copy.id, copy.layout[device]);
    section = { ...section, components: section.components.map((component) => {
      const cell = placed.find((item) => item.id === component.id);
      return cell ? { ...component, layout: { ...component.layout, [device]: { x: cell.x, y: cell.y, w: cell.w, h: cell.h } } } : component;
    }) };
  }
  return { doc: mapSection(doc, found.section.id, () => normalizeOrder(section)), componentId: copy.id };
}

/**
 * A just-added component dropped on `cell` (desktop/tablet/mobile = the active `device` only). Unlike a move, a new item never
 * gets "rejected": whatever is in the way is pushed down, because adding is allowed to make the page longer.
 */
export function placeNewComponent(doc: PanelDocument, componentId: string, device: Device, cell: Cell): PanelDocument {
  const found = findComponent(doc, componentId);
  if (!found) return doc;
  const placed = placeItem(positions(found.section, device), componentId, cell);
  return mapSection(doc, found.section.id, (section) => normalizeOrder({
    ...section,
    components: section.components.map((component) => {
      const next = placed.find((item) => item.id === component.id);
      return next ? { ...component, layout: { ...component.layout, [device]: { x: next.x, y: next.y, w: next.w, h: next.h } } } : component;
    }),
  }));
}

/**
 * Layout of `device` derived from the desktop one. Only ever runs on an explicit user action (existing layouts are never re-derived
 * automatically). Tablet reuses the desktop cells (same 12-column contract). Mobile stacks the components in reading order, one per row, full width.
 */
export function deriveDeviceLayout(doc: PanelDocument, device: Device): PanelDocument {
  if (device === 'desktop') return doc;
  return {
    ...doc,
    sections: doc.sections.map((section) => {
      const stacked = new Map<string, Cell>();
      if (device === 'mobile') {
        let y = 0;
        for (const component of readingOrder(section.components, (item) => item.layout.desktop)) {
          const h = component.layout.desktop.h;
          stacked.set(component.id, { x: 0, y, w: 12, h });
          y += h;
        }
      }
      return { ...section, components: section.components.map((component) => ({ ...component, layout: { ...component.layout, [device]: { ...(device === 'mobile' ? stacked.get(component.id)! : component.layout.desktop) } } })) };
    }),
  };
}

/** How many components would move or resize if `deriveDeviceLayout` ran (for the confirmation). */
export function deriveChangeCount(doc: PanelDocument, device: Device): number {
  const next = deriveDeviceLayout(doc, device);
  let count = 0;
  doc.sections.forEach((section, index) => section.components.forEach((component, i) => {
    const a = component.layout[device]; const b = next.sections[index]!.components[i]!.layout[device];
    if (a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h) count += 1;
  }));
  return count;
}

export function removeComponent(doc: PanelDocument, componentId: string): PanelDocument {
  const found = findComponent(doc, componentId);
  if (!found) return doc;
  return mapSection(doc, found.section.id, (section) => normalizeOrder({ ...section, components: section.components.filter((component) => component.id !== componentId) }));
}

/**
 * Set one component's cell on one breakpoint with the bounded collision policy of `resolvePlacement` (free / swap / limited
 * push). An invalid target returns the document untouched, so a move can never stretch the layout downwards.
 */
/** Outcome of dropping a component on `cell` (for the drag ghost): same rules `setComponentCell` applies. */
export function placementStatus(doc: PanelDocument, componentId: string, device: Device, cell: Cell) {
  const found = findComponent(doc, componentId);
  return found ? resolvePlacement(positions(found.section, device), componentId, cell).status : 'rejected' as const;
}

export function setComponentCell(doc: PanelDocument, componentId: string, device: Device, cell: Cell): PanelDocument {
  const found = findComponent(doc, componentId);
  if (!found) return doc;
  const { status, items: placed } = resolvePlacement(positions(found.section, device), componentId, cell);
  if (status === 'rejected') return doc;
  return mapSection(doc, found.section.id, (section) => normalizeOrder({
    ...section,
    components: section.components.map((component) => {
      const next = placed.find((item) => item.id === component.id);
      if (!next) return component;
      const current = component.layout[device];
      if (current.x === next.x && current.y === next.y && current.w === next.w && current.h === next.h) return component;
      return { ...component, layout: { ...component.layout, [device]: { x: next.x, y: next.y, w: next.w, h: next.h } } };
    }),
  }));
}

export function setComponentProps(doc: PanelDocument, componentId: string, patch: Record<string, unknown>): PanelDocument {
  const found = findComponent(doc, componentId);
  if (!found) return doc;
  return mapSection(doc, found.section.id, (section) => ({
    ...section,
    components: section.components.map((component) => {
      if (component.id !== componentId) return component;
      const props = { ...component.props };
      for (const [key, value] of Object.entries(patch)) { if (value === undefined) delete props[key]; else props[key] = value; }
      return { ...component, props };
    }),
  }));
}

/** D3: restrict a component to roles/groups (undefined clears it). CORECROW enforces it on published documents. */
export function setComponentVisibility(doc: PanelDocument, componentId: string, visibility: { roles: string[]; groupIds: string[] } | undefined): PanelDocument {
  const found = findComponent(doc, componentId);
  if (!found) return doc;
  const clean = visibility && { ...(visibility.roles.length ? { roles: visibility.roles } : {}), ...(visibility.groupIds.length ? { groupIds: visibility.groupIds } : {}) };
  return mapSection(doc, found.section.id, (section) => ({
    ...section,
    components: section.components.map((component) => {
      if (component.id !== componentId) return component;
      const { visibility: _old, ...rest } = component;
      return clean ? { ...rest, visibility: clean } : rest;
    }),
  }));
}

export function setComponentBinding(doc: PanelDocument, componentId: string, key: string, reference: Component['bindings'][string] | null): PanelDocument {
  const found = findComponent(doc, componentId);
  if (!found) return doc;
  return mapSection(doc, found.section.id, (section) => ({
    ...section,
    components: section.components.map((component) => {
      if (component.id !== componentId) return component;
      const bindings = { ...component.bindings };
      if (reference === null) delete bindings[key]; else bindings[key] = reference;
      return { ...component, bindings };
    }),
  }));
}

export type StructureIssueCode = 'DUPLICATE_ID' | 'TOO_MANY_SECTIONS' | 'TOO_MANY_COMPONENTS' | 'GEOMETRY';
export interface StructureIssue { code: StructureIssueCode; sectionId?: string; componentId?: string }

/** Local structural checks run before save/publish; CORECROW remains the authority and re-validates everything. */
export function validateStructure(doc: PanelDocument): StructureIssue[] {
  const issues: StructureIssue[] = [];
  const seen = new Set<string>();
  if (doc.sections.length > MAX_SECTIONS) issues.push({ code: 'TOO_MANY_SECTIONS' });
  for (const section of doc.sections) {
    if (seen.has(section.id)) issues.push({ code: 'DUPLICATE_ID', sectionId: section.id });
    seen.add(section.id);
    if (section.components.length > MAX_COMPONENTS_PER_SECTION) issues.push({ code: 'TOO_MANY_COMPONENTS', sectionId: section.id });
    for (const component of section.components) {
      if (seen.has(component.id)) issues.push({ code: 'DUPLICATE_ID', sectionId: section.id, componentId: component.id });
      seen.add(component.id);
      for (const device of DEVICES) {
        const { x, y, w, h } = component.layout[device];
        if (![x, y, w, h].every(Number.isInteger) || x < 0 || w < 1 || x + w > 12 || y < 0 || h < 1 || h > 100)
          issues.push({ code: 'GEOMETRY', sectionId: section.id, componentId: component.id });
      }
    }
  }
  return issues;
}
