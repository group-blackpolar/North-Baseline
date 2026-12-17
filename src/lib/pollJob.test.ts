import assert from 'node:assert/strict';
import test from 'node:test';
import { pollJob } from './pollJob.ts';

const instant = async () => undefined;
const answers = (...items: Array<{ status: 'RUNNING' | 'DONE' | 'FAILED' } | Error>) => { let i = 0; return async () => { const item = items[Math.min(i++, items.length - 1)]!; if (item instanceof Error) throw item; return item; }; };

test('keeps asking while the job runs and returns the finished one', async () => {
  const waits: number[] = [];
  const job = await pollJob(answers({ status: 'RUNNING' }, { status: 'RUNNING' }, { status: 'DONE' }), { wait: async (ms) => { waits.push(ms); }, firstMs: 10, everyMs: 20 });
  assert.equal(job.status, 'DONE');
  assert.deepEqual(waits, [10, 20, 20]);
});

test('a failed job is returned, not thrown', async () => {
  assert.equal((await pollJob(answers({ status: 'FAILED' }), { wait: instant })).status, 'FAILED');
});

test('a dropped connection is retried, a refusal is not', async () => {
  const flaky = Object.assign(new Error('network'), {});
  assert.equal((await pollJob(answers(flaky, flaky, { status: 'DONE' }), { wait: instant })).status, 'DONE');
  await assert.rejects(pollJob(answers(Object.assign(new Error('gone'), { status: 404 })), { wait: instant }), /gone/);
  await assert.rejects(pollJob(answers(flaky), { wait: instant, retries: 2 }), /network/);
});

test('leaving stops the polling', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(pollJob(answers({ status: 'RUNNING' }), { signal: controller.signal }));
});
