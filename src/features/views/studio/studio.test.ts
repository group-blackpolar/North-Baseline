import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { appendCell, clampCell, columnAt, growBy, nudge, overlaps, placeItem, resizeCell, resolvePlacement, rowAt } from './grid.ts';
import { COALESCE_MS, HISTORY_LIMIT, emptyHistory, record, redo, undo } from './history.ts';
import { addComponent, addSection, duplicateComponent, findComponent, removeComponent, removeSection, setComponentBinding, setComponentCell, setComponentProps, setSectionName, validateStructure } from './documentOps.ts';
import { diffDocuments } from './docDiff.ts';
import { bindingColumns, measureAlias, staleKeys, suggestProps, type BindingLike } from './bindingModel.ts';
import { acceptsBinding, addableDefinitions, defaultSizes, definitionOf } from './registry.ts';

const empty = () => ({ schemaVersion: 1 as const, defaultLocale: 'es', fallbackLocales: ['en'], sections: [] });

test('grid: clamp keeps the CORECROW contract', () => {
  assert.deepEqual(clampCell({ x: 10, y: -3, w: 9, h: 500 }), { x: 3, y: 0, w: 9, h: 100 });
  assert.deepEqual(clampCell({ x: 0, y: 0, w: 0, h: 0 }), { x: 0, y: 0, w: 1, h: 1 });
});

test('grid: placing pushes colliders down and never moves the placed item', () => {
  const items = [{ id: 'a', x: 0, y: 0, w: 6, h: 2 }, { id: 'b', x: 0, y: 2, w: 6, h: 2 }, { id: 'c', x: 6, y: 0, w: 6, h: 2 }];
  const result = placeItem(items, 'c', { x: 0, y: 0, w: 6, h: 2 });
  const byId = Object.fromEntries(result.map((item) => [item.id, item]));
  assert.equal(byId.c!.y, 0);
  assert.equal(byId.a!.y, 2);
  assert.equal(byId.b!.y, 4); // cascaded
  for (const left of result) for (const right of result) if (left.id < right.id) assert.equal(overlaps(left, right), false);
});

test('grid: placement is free, swaps, pushes within bounds or is rejected', () => {
  const items = [{ id: 'a', x: 0, y: 0, w: 6, h: 2 }, { id: 'b', x: 6, y: 0, w: 6, h: 2 }, { id: 'c', x: 0, y: 2, w: 12, h: 2 }];
  assert.equal(resolvePlacement(items, 'a', { x: 0, y: 4, w: 6, h: 2 }).status, 'free');
  const swap = resolvePlacement(items, 'a', { x: 6, y: 0, w: 6, h: 2 });
  assert.equal(swap.status, 'swap');
  assert.deepEqual(swap.items.find((item) => item.id === 'b'), { id: 'b', x: 0, y: 0, w: 6, h: 2 });
  // Landing on two items cannot swap; pushing would grow the page past its bottom (4) + the mover's own bottom (6): allowed up to that.
  const pushed = resolvePlacement(items, 'a', { x: 0, y: 1, w: 12, h: 3 });
  assert.notEqual(pushed.status, 'swap');
  for (const left of pushed.items) for (const right of pushed.items) if (left.id < right.id && pushed.status !== 'rejected') assert.equal(overlaps(left, right), false);
  // A resize that would push the stack far below the existing bottom is rejected and nothing moves.
  const tall = resolvePlacement(items, 'a', { x: 0, y: 0, w: 12, h: 40 });
  assert.equal(tall.status === 'rejected' || Math.max(...tall.items.map((item) => item.y + item.h)) <= 40, true);
  const tight = [{ id: 'a', x: 0, y: 0, w: 12, h: 1 }, { id: 'b', x: 0, y: 1, w: 12, h: 1 }, { id: 'c', x: 0, y: 2, w: 12, h: 1 }];
  const rejected = resolvePlacement(tight, 'a', { x: 0, y: 1, w: 12, h: 2 });
  assert.equal(rejected.status, 'rejected');
  assert.deepEqual(rejected.items, tight);
});

test('grid: resize handles respect edges', () => {
  const start = { x: 4, y: 1, w: 4, h: 2 };
  assert.deepEqual(resizeCell(start, 'e', 20, 0), { x: 4, y: 1, w: 8, h: 2 });
  assert.deepEqual(resizeCell(start, 'w', -2, 0), { x: 2, y: 1, w: 6, h: 2 });
  assert.deepEqual(resizeCell(start, 'w', 10, 0), { x: 7, y: 1, w: 1, h: 2 }); // right edge fixed, min width 1
  assert.deepEqual(resizeCell(start, 'se', 1, 3), { x: 4, y: 1, w: 5, h: 5 });
  assert.equal(growBy({ x: 10, y: 0, w: 2, h: 1 }, 3, 0).w, 2);
  assert.deepEqual(nudge({ x: 0, y: 0, w: 3, h: 1 }, -1, -1), { x: 0, y: 0, w: 3, h: 1 });
});

test('grid: pointer to cell conversion handles uneven rows and drops below content', () => {
  assert.equal(columnAt(0, 1200, 16), 0);
  assert.equal(columnAt(1199, 1200, 16), 11);
  assert.equal(rowAt(10, [32, 100], 16), 0);
  assert.equal(rowAt(60, [32, 100], 16), 1);
  assert.ok(rowAt(1000, [32, 100], 16) > 2);
  assert.deepEqual(appendCell([{ x: 0, y: 0, w: 12, h: 2 }], 6, 3), { x: 0, y: 2, w: 6, h: 3 });
  // Beside the last band when it fits, below when it does not.
  assert.deepEqual(appendCell([{ x: 0, y: 0, w: 3, h: 2 }], 6, 6), { x: 3, y: 0, w: 6, h: 6 });
  assert.deepEqual(appendCell([{ x: 0, y: 0, w: 3, h: 2 }, { x: 3, y: 0, w: 6, h: 6 }], 4, 6), { x: 0, y: 6, w: 4, h: 6 });
  assert.deepEqual(appendCell([], 4, 2), { x: 0, y: 0, w: 4, h: 2 });
});

test('history: undo/redo, coalescing and limit', () => {
  let history = emptyHistory<number>();
  history = record(history, 0, { key: 'k', now: 1000 });
  history = record(history, 1, { key: 'k', now: 1100 }); // merged
  assert.equal(history.past.length, 1);
  history = record(history, 2, { key: 'k', now: 1100 + COALESCE_MS + 1 });
  assert.equal(history.past.length, 2);
  const back = undo(history, 3)!;
  assert.equal(back.state, 2);
  const forward = redo(back.history, back.state)!;
  assert.equal(forward.state, 3);
  assert.equal(undo(emptyHistory<number>(), 0), null);
  let big = emptyHistory<number>();
  for (let index = 0; index < HISTORY_LIMIT + 20; index++) big = record(big, index);
  assert.equal(big.past.length, HISTORY_LIMIT);
  // A new edit after an undo discards the redo branch.
  assert.equal(record(back.history, 9).future.length, 0);
});

test('documentOps: add, duplicate, remove keep ids unique and geometry valid', () => {
  const first = addComponent(empty(), null, { type: 'metric', props: { label: { es: 'A', en: 'A' } } })!;
  assert.equal(first.doc.sections.length, 1);
  const second = addComponent(first.doc, first.sectionId, { type: 'bar_chart', props: {} })!;
  const chart = findComponent(second.doc, second.componentId)!.component;
  assert.deepEqual(chart.layout.desktop, { x: 3, y: 0, w: 6, h: 6 }); // beside the metric on desktop
  assert.deepEqual(chart.layout.mobile, { x: 0, y: 2, w: 12, h: 6 }); // stacked below it on mobile
  const copy = duplicateComponent(second.doc, second.componentId)!;
  assert.notEqual(copy.componentId, second.componentId);
  assert.deepEqual(validateStructure(copy.doc), []);
  const removed = removeComponent(copy.doc, second.componentId);
  assert.equal(findComponent(removed, second.componentId), null);
  assert.deepEqual(removed.sections[0]!.components.map((component) => component.order), [0, 1]);
});

test('documentOps: moving on one breakpoint leaves the others untouched', () => {
  const a = addComponent(empty(), null, { type: 'heading', props: {} })!;
  const b = addComponent(a.doc, a.sectionId, { type: 'card', props: {} })!;
  const moved = setComponentCell(b.doc, b.componentId, 'mobile', { x: 0, y: 0, w: 12, h: 2 });
  const heading = findComponent(moved, a.componentId)!.component;
  assert.ok(heading.layout.mobile.y >= 2); // pushed on mobile
  assert.equal(heading.layout.desktop.y, 0); // desktop unchanged
  assert.deepEqual(validateStructure(moved), []);
});

test('documentOps: props, bindings and section names', () => {
  const a = addComponent(empty(), null, { type: 'metric', props: { label: { es: 'x' }, value: '0' } })!;
  let doc = setComponentProps(a.doc, a.componentId, { value: undefined, fieldKey: 'total' });
  assert.equal('value' in findComponent(doc, a.componentId)!.component.props, false);
  doc = setComponentBinding(doc, a.componentId, 'data', { sourceType: 'dataset', sourceId: 'b1', datasetId: 'd1' });
  assert.equal(Object.keys(findComponent(doc, a.componentId)!.component.bindings).length, 1);
  doc = setComponentBinding(doc, a.componentId, 'data', null);
  assert.deepEqual(findComponent(doc, a.componentId)!.component.bindings, {});
  doc = setSectionName(doc, a.sectionId, 'es', 'KPIs');
  assert.equal(doc.sections[0]!.name?.es, 'KPIs');
  doc = setSectionName(doc, a.sectionId, 'es', '  ');
  assert.equal(doc.sections[0]!.name, undefined);
  const grown = addSection(doc)!;
  assert.equal(removeSection(grown.doc, grown.sectionId).sections.length, 1);
});

test('docDiff: summarises structural changes', () => {
  const a = addComponent(empty(), null, { type: 'heading', props: { text: { es: 'a' } } })!;
  assert.equal(diffDocuments(a.doc, a.doc).identical, true);
  const edited = setComponentProps(a.doc, a.componentId, { text: { es: 'b' } });
  const moved = setComponentCell(edited, a.componentId, 'desktop', { x: 2, y: 0, w: 6, h: 1 });
  const added = addComponent(moved, a.sectionId, { type: 'divider', props: {} })!;
  const diff = diffDocuments(a.doc, added.doc);
  const kinds = diff.components.map((change) => change.kind).sort();
  assert.deepEqual(kinds, ['added', 'configured', 'moved']);
  assert.equal(diffDocuments(added.doc, a.doc).components.some((change) => change.kind === 'removed'), true);
  assert.equal(diffDocuments(null, a.doc).components[0]!.kind, 'added');
});

test('bindingModel: columns come from the declared query and drive compatibility', () => {
  const fields = new Map([['f-country', { label: 'País', type: 'TEXT' as const }], ['f-amount', { label: 'Monto', type: 'DECIMAL' as const }]]);
  const aggregate: BindingLike = { id: 'b', datasetId: 'd', name: 'n', query: { mode: 'AGGREGATE', groupBy: ['f-country'], measures: [{ alias: 'total', operation: 'SUM', fieldId: 'f-amount' }] } };
  const columns = bindingColumns(aggregate, fields);
  assert.deepEqual(columns.map((column) => [column.key, column.role, column.numeric]), [['f-country', 'dimension', false], ['total', 'measure', true]]);
  const bar = suggestProps('bar_chart', columns);
  assert.equal(bar.compatibility, 'ok');
  assert.equal(bar.props.categoryKey, 'f-country');
  assert.equal(suggestProps('donut_chart', columns).props.valueKey, 'total');
  assert.equal(suggestProps('metric', columns).props.fieldKey, 'total');
  const rows: BindingLike = { id: 'b2', datasetId: 'd', name: 'n', query: { mode: 'ROWS', fields: ['f-country'] } };
  assert.equal(suggestProps('bar_chart', bindingColumns(rows, fields)).compatibility, 'NO_NUMERIC');
  assert.equal(suggestProps('metric', bindingColumns(rows, fields)).compatibility, 'NO_NUMERIC');
  assert.deepEqual(staleKeys('bar_chart', { categoryKey: 'f-country', series: [{ key: 'gone' }] }, columns), ['gone']);
});

test('registry: assets are not addable and charts require a binding', () => {
  assert.equal(addableDefinitions().some((definition) => ['image', 'video', 'file', 'document_workspace', 'evaluation_workspace', 'pilot_workspace'].includes(definition.type)), false);
  assert.equal(definitionOf('bar_chart')?.binding, 'required');
  assert.equal(acceptsBinding('heading'), false);
  assert.equal(defaultSizes('metric').mobile.w, 12);
});

import { cellRect } from './grid.ts';
test('grid: cell rectangles account for gaps and uneven rows', () => {
  const metrics = { width: 1200, gap: 12, tracks: [32, 100, 32] };
  const rect = cellRect({ x: 6, y: 1, w: 6, h: 2 }, metrics);
  assert.equal(rect.top, 32 + 12);
  assert.equal(rect.height, 100 + 12 + 32);
  const col = (1200 - 12 * 11) / 12;
  assert.equal(Math.round(rect.left), Math.round(6 * (col + 12)));
  assert.equal(Math.round(rect.width), Math.round(6 * col + 5 * 12));
});

import { RECOVERY_TTL_MS, clearRecovery, readRecovery, recoveryKey, shouldOffer, writeRecovery } from './recovery.ts';
function memoryStore() { const map = new Map<string, string>(); return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); } }; }
test('recovery: round-trips, expires, and is offered only for the same server draft', () => {
  const store = memoryStore();
  const key = recoveryKey('o', 'p');
  assert.equal(readRecovery(store, key), null);
  assert.equal(writeRecovery(store, key, { baseEtag: 'e1', savedAt: 1000, document: { a: 1 } }), true);
  const entry = readRecovery<{ a: number }>(store, key, 2000)!;
  assert.equal(shouldOffer(entry, 'e1', { a: 2 }), true);
  assert.equal(shouldOffer(entry, 'e1', { a: 1 }), false); // identical to the server draft: nothing to recover
  assert.equal(shouldOffer(entry, 'e2', { a: 2 }), false); // server moved on: never offer a stale overwrite
  assert.equal(readRecovery(store, key, 1000 + RECOVERY_TTL_MS + 1), null);
  assert.equal(store.getItem(key), null); // expired entries are removed
  writeRecovery(store, key, { baseEtag: 'e', savedAt: 1, document: 1 });
  clearRecovery(store, key);
  assert.equal(readRecovery(store, key), null);
  assert.equal(writeRecovery(null, key, { baseEtag: 'e', savedAt: 1, document: 1 }), false);
  assert.equal(writeRecovery(store, key, { baseEtag: 'e', savedAt: 1, document: 'x'.repeat(2_000_000) }), false);
});

test('bindingModel: measure aliases satisfy the CORECROW alias pattern', () => {
  const ok = /^[a-z][a-z0-9_]{0,63}$/;
  for (const [op, label] of [['SUM', 'Monto total'], ['AVG', 'Ñandú (kg)'], ['MAX', '123'], ['MIN', '***'], ['SUM', 'x'.repeat(200)]] as const) assert.match(measureAlias(op, label), ok);
  assert.equal(measureAlias('COUNT', undefined), 'total');
  assert.equal(measureAlias('SUM', 'Monto'), 'sum_monto');
});

import { VIEW_TEMPLATES, createDocumentFromTemplate } from '../viewTemplates.ts';
test('templates: generic, schema-shaped, and free of sample data', () => {
  for (const id of VIEW_TEMPLATES) {
    const doc = createDocumentFromTemplate(id, 'Mi vista');
    assert.ok(doc.sections.length >= 1, id);
    assert.deepEqual(validateStructure(doc), [], id);
    const all = doc.sections.flatMap((section) => section.components);
    for (const component of all) {
      assert.equal(Object.keys(component.bindings).length, 0, 'templates never carry bindings'); // the admin connects their own data
      if (component.type === 'metric') {
        assert.equal(component.props.value, undefined, 'no invented KPI values');
        assert.ok(['number', 'currency', 'percent', 'duration', 'text'].includes(String(component.props.format)), 'format must be a CORECROW enum value');
      }
      if (component.type === 'table') assert.deepEqual(component.props.rows, []);
    }
    // Two independent copies share no identifiers.
    const again = createDocumentFromTemplate(id, 'Mi vista').sections.flatMap((section) => section.components);
    assert.equal(all.some((component) => again.some((other) => other.id === component.id)), false);
  }
  assert.equal(createDocumentFromTemplate('blank', 'Mi vista').sections[0]!.components[0]!.props.text instanceof Object, true);
});

test('a new section has fixed 32px rows, and adding to a section that no longer exists falls back instead of doing nothing', () => {
  const base = { schemaVersion: 1 as const, defaultLocale: 'es', fallbackLocales: [] as string[], sections: [] };
  const first = addSection(base)!;
  assert.equal(first.doc.sections[0]!.layout.rowHeight, 32);
  const added = addComponent(first.doc, 'removed-section-id', { type: 'heading', props: {} });
  assert.ok(added, 'stale section id must not make add a no-op');
  assert.equal(added!.sectionId, first.sectionId);
});

// ── Shared grid engine (T-201): one definition of rows, band and tracks for the renderer, fit scale and Studio ──
import { GAP_PX, groupedIds, matrixOf, matrixStyle } from '../layout/gridEngine.ts';
const at = (id: string, type: string, y: number, h: number, props?: Record<string, unknown>) => ({ id, type, props, layout: { desktop: { y, h }, tablet: { y, h }, mobile: { y, h } } });

test('matrixOf: only desktop with rowHeight; fit lifts the filter band out of the rows; grouped members do not count', () => {
  const section = { layout: { rowHeight: 16, fit: true, gap: 'md' as const }, components: [at('t', 'title_bar', 0, 2), at('f', 'filter_bar', 2, 3), at('a', 'card', 5, 10), at('g', 'panel_group', 15, 5, { items: [{ componentId: 'a' }] })] };
  assert.deepEqual(matrixOf(section, 'desktop'), { rowHeight: 16, rows: 15, fit: true, band: 5, gap: 'md' }); // bottom 20 - band 5; 'a' is grouped but the group itself counts
  assert.equal(matrixOf(section, 'tablet'), null);
  assert.equal(matrixOf({ ...section, layout: { gap: 'md' as const } }, 'desktop'), null, 'no rowHeight: flowing rows');
  assert.deepEqual([...groupedIds(section)], ['a']);
  const notFit = matrixOf({ ...section, layout: { rowHeight: 16 } }, 'desktop')!;
  assert.equal(notFit.band, 0, 'without fit the filter bar stays inside the matrix');
  assert.equal(notFit.rows, 20);
});

test('matrixStyle: fixed rows, or rows that stretch (minmax) with a min height from rows, gap and scale', () => {
  const fixed = matrixStyle({ rowHeight: 16, rows: 4, fit: false, band: 0, gap: 'md' }, 1);
  assert.equal(fixed.gridTemplateRows, 'repeat(4, 16px)');
  assert.equal(fixed.minHeight, undefined);
  const fit = matrixStyle({ rowHeight: 16, rows: 4, fit: true, band: 0, gap: 'md' }, 0.5);
  assert.equal(fit.gridTemplateRows, 'repeat(4, minmax(8px, 1fr))');
  assert.equal(fit.minHeight, 4 * 8 + 3 * Math.round(GAP_PX.md * 0.5));
});

test('placement property: any placement keeps every item inside the 12 columns, never overlapping, and the mover where it asked (push) or unchanged (rejected)', () => {
  let seed = 12345; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let round = 0; round < 300; round++) {
    const items = [] as Array<{ id: string; x: number; y: number; w: number; h: number }>;
    for (let i = 0; i < 1 + rnd(6); i++) {
      const w = 1 + rnd(6), h = 1 + rnd(5);
      const cell = appendCell(items, w, h);
      items.push({ id: `i${i}`, ...cell });
    }
    const mover = items[rnd(items.length)]!;
    const target = { x: rnd(12), y: rnd(12), w: 1 + rnd(6), h: 1 + rnd(5) };
    const result = resolvePlacement(items, mover.id, target);
    for (const a of result.items) {
      assert.ok(a.x >= 0 && a.x + a.w <= 12 && a.w >= 1 && a.h >= 1 && a.y >= 0, 'inside the contract');
      for (const b of result.items) if (a.id !== b.id) assert.ok(!overlaps(a, b), `no overlap (${result.status})`);
    }
    if (result.status === 'rejected') assert.deepEqual(result.items, items, 'rejected leaves the layout unchanged');
  }
});

// ── T-203: tablet/mobile layouts are independent and only derived on explicit request ──
import { deriveChangeCount, deriveDeviceLayout } from './documentOps.ts';
test('editing mobile never changes desktop; deriving is explicit, deterministic, idempotent and overlap-free', () => {
  const base = { schemaVersion: 1 as const, defaultLocale: 'es', fallbackLocales: [] as string[], sections: [] };
  let doc = addSection(base)!.doc; const sectionId = doc.sections[0]!.id;
  for (const type of ['heading', 'card', 'card', 'list']) doc = addComponent(doc, sectionId, { type, props: {} })!.doc;
  const desktopBefore = JSON.stringify(doc.sections[0]!.components.map((c) => c.layout.desktop));
  const first = doc.sections[0]!.components[1]!;
  const moved = setComponentCell(doc, first.id, 'mobile', { x: 0, y: 40, w: 12, h: 3 });
  assert.equal(JSON.stringify(moved.sections[0]!.components.map((c) => c.layout.desktop)), desktopBefore, 'desktop untouched by a mobile edit');
  assert.equal(deriveDeviceLayout(doc, 'desktop'), doc, 'desktop is never derived');
  const derived = deriveDeviceLayout(moved, 'mobile');
  const cells = derived.sections[0]!.components.map((c) => c.layout.mobile);
  for (const a of cells) { assert.equal(a.x, 0); assert.equal(a.w, 12); }
  for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) assert.ok(!overlaps(cells[i]!, cells[j]!), 'stacked, no overlap');
  assert.equal(JSON.stringify(derived.sections[0]!.components.map((c) => c.layout.desktop)), desktopBefore, 'desktop untouched by derive');
  assert.deepEqual(deriveDeviceLayout(derived, 'mobile'), derived, 'idempotent');
  assert.ok(deriveChangeCount(moved, 'mobile') >= 1);
  assert.equal(deriveChangeCount(derived, 'mobile'), 0);
  const tablet = deriveDeviceLayout(doc, 'tablet').sections[0]!.components.map((c) => [c.layout.tablet, c.layout.desktop]);
  for (const [t, d] of tablet) assert.deepEqual(t, d, 'tablet reuses the desktop cells');
});

// ── T-104: view envelope export / import (dry run) ──
import { MAX_ENVELOPE_CHARS, buildEnvelope, canonical, parseEnvelope, stripMissingBindings } from './viewEnvelope.ts';
const sampleDoc = () => {
  let doc = addSection({ schemaVersion: 1 as const, defaultLocale: 'es', fallbackLocales: [] as string[], sections: [] })!.doc;
  doc = addComponent(doc, doc.sections[0]!.id, { type: 'heading', props: { text: { es: 'Hola' }, level: 2 } })!.doc;
  const kpi = addComponent(doc, doc.sections[0]!.id, { type: 'kpi_card', props: {}, bindings: { data: { sourceType: 'dataset', sourceId: 'bind-1', datasetId: 'ds-1' } } as never })!;
  return kpi.doc;
};
test('envelope round trip is semantically identical and imports only as a document (never published)', () => {
  const doc = sampleDoc();
  const text = JSON.stringify(buildEnvelope(doc, { name: 'x', source: 'draft' }), null, 2);
  const result = parseEnvelope(text, { availableBindingIds: ['bind-1'] });
  assert.ok(result.ok, JSON.stringify(result.issues));
  assert.equal(canonical(result.document), canonical(doc));
  assert.deepEqual(result.missingBindings, []);
  assert.deepEqual(buildEnvelope(doc, { source: 'draft' }).dependencies.bindingIds, ['bind-1']);
});
test('import rejects bad input: size, json, format, version, depth, forbidden keys, unknown types, bad cells, unsafe content', () => {
  const ok = JSON.parse(JSON.stringify(buildEnvelope(sampleDoc(), { source: 'draft' })));
  const code = (text: string, unsafe?: (v: unknown) => boolean) => parseEnvelope(text, { availableBindingIds: [], isUnsafe: unsafe }).issues[0]?.code;
  assert.equal(code('x'.repeat(MAX_ENVELOPE_CHARS + 1)), 'TOO_LARGE');
  assert.equal(code('{nope'), 'INVALID_JSON');
  assert.equal(code(JSON.stringify({ ...ok, format: 'other' })), 'WRONG_FORMAT');
  assert.equal(code(JSON.stringify({ ...ok, formatVersion: 99 })), 'UNSUPPORTED_VERSION');
  assert.equal(code('{"format":"north.view","formatVersion":1,"x":{"__proto__":{"a":1}},"document":{}}'), 'FORBIDDEN_KEY');
  let deep: unknown = 1; for (let i = 0; i < 60; i++) deep = { a: deep };
  assert.equal(code(JSON.stringify({ ...ok, extra: deep })), 'TOO_DEEP');
  const unknown = JSON.parse(JSON.stringify(ok)); unknown.document.sections[0].components[0].type = 'script_runner';
  assert.equal(code(JSON.stringify(unknown)), 'UNKNOWN_TYPE');
  const bad = JSON.parse(JSON.stringify(ok)); bad.document.sections[0].components[0].layout.mobile = { x: 9, y: 0, w: 6, h: 1 };
  assert.equal(code(JSON.stringify(bad)), 'BAD_LAYOUT');
  assert.equal(code(JSON.stringify(ok), () => true), 'UNSAFE_CONTENT');
});
test('missing bindings are reported and can be stripped explicitly', () => {
  const text = JSON.stringify(buildEnvelope(sampleDoc(), { source: 'draft' }));
  const result = parseEnvelope(text, { availableBindingIds: [] });
  assert.deepEqual(result.missingBindings, ['bind-1']);
  const stripped = stripMissingBindings(result.document!, []);
  assert.deepEqual(stripped.sections[0]!.components.map((c) => Object.keys(c.bindings ?? {}).length), [0, 0]);
});

// ── T-106: autosave checkpoint policy (every server save is an immutable revision) ──
import { CHECKPOINT_MS, QUIET_MS, nextSaveDelay } from '../autosavePolicy.ts';
test('autosave waits for quiet and never saves closer than one checkpoint to the previous save', () => {
  const t0 = 1_000_000;
  assert.equal(nextSaveDelay(t0, 0), QUIET_MS, 'first save: just wait for quiet');
  assert.equal(nextSaveDelay(t0, t0 - 10_000), CHECKPOINT_MS - 10_000, 'saved 10s ago: wait for the checkpoint');
  assert.equal(nextSaveDelay(t0, t0 - CHECKPOINT_MS - 1), QUIET_MS, 'checkpoint already passed: quiet only');
  // a 30-minute editing session produces at most ~15 revisions, not one per pause
  let now = t0, last = 0, saves = 0;
  while (now < t0 + 30 * 60_000) { now += nextSaveDelay(now, last); last = now; saves += 1; }
  assert.ok(saves <= 16, `saves=${saves}`);
});

test('T-103: hero and definition_list are addable; the library lists 24 addable types and media/workspaces stay out', () => {
  const addable = addableDefinitions().map((definition) => definition.type);
  assert.ok(addable.includes('hero') && addable.includes('definition_list'));
  assert.equal(addable.length, 24);
  for (const blocked of ['image', 'video', 'file', 'evaluation_workspace', 'document_workspace', 'pilot_workspace']) assert.ok(!addable.includes(blocked), blocked);
});

import { groupableComponents, panelGroupItems } from './documentOps.ts';
test('panel_group is built from real sibling components, refused with fewer than two, and members are never shared between groups', () => {
  let doc = addSection({ schemaVersion: 1 as const, defaultLocale: 'es', fallbackLocales: [] as string[], sections: [] })!.doc;
  const sid = doc.sections[0]!.id;
  assert.equal(addComponent(doc, sid, { type: 'panel_group', props: {} }), null, 'empty section: refused');
  doc = addComponent(doc, sid, { type: 'card', props: { title: { es: 'Uno' } } })!.doc;
  assert.equal(addComponent(doc, sid, { type: 'panel_group', props: {} }), null, 'one component: refused');
  doc = addComponent(doc, sid, { type: 'card', props: { title: { es: 'Dos' } } })!.doc;
  doc = addComponent(doc, sid, { type: 'heading', props: { text: { es: 'Tres' }, level: 2 } })!.doc;
  const added = addComponent(doc, sid, { type: 'panel_group', props: {} })!;
  const group = added.doc.sections[0]!.components.find((c) => c.id === added.componentId)!;
  const items = group.props.items as Array<{ componentId: string; label: Record<string, string> }>;
  assert.equal(items.length, 3);
  assert.ok(items.every((item) => doc.sections[0]!.components.some((c) => c.id === item.componentId)), 'only real ids');
  assert.deepEqual(items.map((item) => item.label.es), ['Uno', 'Dos', 'Tres']);
  assert.equal(groupableComponents(added.doc.sections[0]!).length, 0, 'members are taken by the first group');
  assert.equal(groupableComponents(added.doc.sections[0]!, added.componentId).length, 3, 'but they are offered to their own group');
  assert.equal(panelGroupItems(added.doc.sections[0]!, 'es', [items[0]!.componentId], added.componentId), null, 'a group needs two');
});
