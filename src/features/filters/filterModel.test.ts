import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { activeCount, chipsOf, filterModeOf, filtersForDefinitions, planFacet, removeChip, selectionToFilters, toggleValue } from './filterModel.ts';

type Def = Parameters<typeof filterModeOf>[0];
const consignee: Def = { fieldId: 'f1', type: 'TEXT', operators: ['EQ', 'IN', 'CONTAINS'] };
const legacy: Def = { fieldId: 'f1', type: 'TEXT', operators: ['EQ'] };
const arrival: Def = { fieldId: 'f2', type: 'DATE', operators: ['GTE', 'LTE'] };

test('control mode follows type and allowed operators', () => {
  assert.equal(filterModeOf(consignee), 'multi');
  assert.equal(filterModeOf(legacy), 'single');
  assert.equal(filterModeOf(arrival), 'range');
  assert.equal(filterModeOf({ fieldId: 'x', type: 'TEXT', operators: ['CONTAINS'] }), 'text');
  assert.equal(filterModeOf({ fieldId: 'x', type: 'TEXT', operators: ['GT', 'LT'] }), 'range');
  assert.equal(filterModeOf({ fieldId: 'x', type: 'TEXT', operators: ['NE'] }), 'none');
});

test('selections become only allowed operators', () => {
  assert.deepEqual(selectionToFilters(consignee, { values: ['A', 'B'] }), [{ fieldId: 'f1', operator: 'IN', value: ['A', 'B'] }]);
  assert.deepEqual(selectionToFilters(consignee, { values: ['A'] }), [{ fieldId: 'f1', operator: 'EQ', value: 'A' }]);
  assert.deepEqual(selectionToFilters(legacy, { values: ['A', 'B'] }), [{ fieldId: 'f1', operator: 'EQ', value: 'A' }]);
  assert.deepEqual(selectionToFilters(arrival, { from: '2026-01-01', to: '2026-01-31' }), [{ fieldId: 'f2', operator: 'GTE', value: '2026-01-01' }, { fieldId: 'f2', operator: 'LTE', value: '2026-01-31' }]);
  assert.deepEqual(selectionToFilters({ fieldId: 'd', type: 'DATETIME', operators: ['GTE', 'LTE'] }, { to: '2026-01-31' }), [{ fieldId: 'd', operator: 'LTE', value: '2026-01-31T23:59:59.999Z' }]);
  assert.deepEqual(selectionToFilters(consignee, { values: [], text: '  ' }), []);
});

test('a binding only receives filters for fields it defines, nothing is trimmed', () => {
  const selections = { f1: { values: ['A'] }, f2: { from: '2026-01-01' }, other: { values: ['x'] } };
  assert.equal(filtersForDefinitions([consignee], selections).length, 1);
  assert.equal(filtersForDefinitions([consignee, arrival], selections, 'f1').length, 1);
  const many: Def[] = Array.from({ length: 12 }, (_, i) => ({ fieldId: `k${i}`, type: 'TEXT', operators: ['EQ'] }));
  assert.equal(filtersForDefinitions(many, Object.fromEntries(many.map((d) => [d.fieldId, { values: ['v'] }]))).length, 12);
});

test('toggle, chips and removal keep selections consistent', () => {
  let selections = { f1: toggleValue(undefined, 'A', true) };
  selections = { f1: toggleValue(selections.f1, 'B', true) };
  assert.deepEqual(selections.f1.values, ['A', 'B']);
  assert.deepEqual(toggleValue({ values: ['A'] }, 'B', false).values, ['B']);
  const chips = chipsOf([{ ...consignee, label: 'Consignee' }], selections);
  assert.deepEqual(chips.map((c) => c.text), ['Consignee: A', 'Consignee: B']);
  const afterOne = removeChip(selections, chips[0]!);
  assert.deepEqual(afterOne.f1?.values, ['B']);
  assert.equal(activeCount(removeChip(afterOne, chips[1]!)), 0);
});

test('facet options come from the binding that applies the active filters, whatever order the bindings registered in', () => {
  const name: Def = { fieldId: 'name', type: 'TEXT', operators: ['IN', 'EQ'] };
  const country: Def = { fieldId: 'country', type: 'TEXT', operators: ['IN', 'EQ'] };
  const date: Def = { fieldId: 'date', type: 'DATE', operators: ['GTE', 'LTE'] };
  const selections = { name: { values: ['A'] }, country: { values: ['X'] }, date: { from: '2026-07-01', to: '2026-09-30' }, stale: { values: ['?'] } };
  const trend = [name, country];
  const full = [name, country, date];
  for (const bindings of [{ trend, ranking: full, kpi: full }, { kpi: full, ranking: full, trend }]) {
    const plan = planFacet(bindings, 'name', selections, new Set(['ranking']))!;
    assert.equal(plan.bindingId, 'ranking');
    assert.deepEqual(plan.ignored, []);
    assert.deepEqual(plan.filters.map((f) => `${f.fieldId} ${f.operator}`), ['country EQ', 'date GTE', 'date LTE']);
  }
  assert.equal(planFacet({ b: full, a: full }, 'name', selections)!.bindingId, 'a');
  // A preferred binding never wins over one that applies more of the selection, and what cannot be applied is reported.
  assert.equal(planFacet({ trend, kpi: full }, 'name', selections, new Set(['trend']))!.bindingId, 'kpi');
  assert.deepEqual(planFacet({ trend }, 'name', { date: { from: '2026-07-01' } }), { bindingId: 'trend', filters: [], ignored: [] });
  assert.deepEqual(planFacet({ trend, other: [date] }, 'name', selections)!.ignored, ['date']);
  assert.equal(planFacet({ trend }, 'missing', selections), null);
});

test('binding filter definitions persist for the session and invalid shapes are dropped (T-033)', async () => {
  const store = new Map<string, string>();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => { store.delete(key); } };
  const { loadDefinitions, saveDefinitions } = await import('./filterModel.ts');
  const definition = { fieldId: 'f1', key: 'consignee', displayName: { en: 'Consignee' }, type: 'TEXT' as const, operators: ['IN' as const] };
  assert.deepEqual(loadDefinitions('p'), {});
  saveDefinitions('p', { b1: [definition] });
  assert.deepEqual(loadDefinitions('p'), { b1: [definition] });
  assert.deepEqual(loadDefinitions('other'), {}, 'per panel');
  store.set('north-filter-definitions-v1:p', JSON.stringify({ b1: [definition], b2: [{ ...definition, type: 'SCRIPT' }], b3: 'x' }));
  assert.deepEqual(loadDefinitions('p'), { b1: [definition] }, 'a binding with any invalid definition is dropped whole');
  saveDefinitions('p', {});
  assert.equal(store.has('north-filter-definitions-v1:p'), false);
});
