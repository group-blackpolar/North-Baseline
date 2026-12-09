import assert from 'node:assert/strict';
import test from 'node:test';
import { retryBusy } from './retryBusy.ts';

const failing = (code: string, times: number) => {
  const state = { calls: 0 };
  const run = async () => { state.calls += 1; if (state.calls <= times) throw Object.assign(new Error(code), { code }); return 'ok'; };
  return { state, run };
};

test('a busy server is asked again until it answers', async () => {
  const { state, run } = failing('SERVICE_BUSY', 2);
  assert.equal(await retryBusy(run, undefined, [1, 1]), 'ok');
  assert.equal(state.calls, 3);
});

test('it gives up after the last delay, and never repeats other errors', async () => {
  const busy = failing('SERVICE_BUSY', 9);
  await assert.rejects(retryBusy(busy.run, undefined, [1, 1]), /SERVICE_BUSY/);
  assert.equal(busy.state.calls, 3);
  const slow = failing('DATASET_QUERY_TIMEOUT', 9);
  await assert.rejects(retryBusy(slow.run, undefined, [1]), /DATASET_QUERY_TIMEOUT/);
  assert.equal(slow.state.calls, 1);
});

test('a reader who leaves while waiting is not retried', async () => {
  const { state, run } = failing('SERVICE_BUSY', 9);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 5);
  await assert.rejects(retryBusy(run, controller.signal, [60_000]), { name: 'AbortError' });
  assert.equal(state.calls, 1);
});
