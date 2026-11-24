// Pure autosave policy (no React) so it can be unit-tested with `node --test`.
/**
 * Every server save is an immutable draft revision (a database trigger forbids updating or deleting revisions, on purpose), so
 * autosave must not save on every pause. Work is protected locally all the time (the editor keeps a recovery copy of every change);
 * the server gets a checkpoint when the person has been quiet for QUIET_MS AND at least CHECKPOINT_MS passed since the last save.
 * It is also saved immediately on Ctrl+S / "Guardar", when the tab is hidden or closed, when leaving the editor and before publishing.
 */
export const QUIET_MS = 15_000;
export const CHECKPOINT_MS = 120_000;

/** Delay before the next automatic server save: wait for quiet, and never closer than CHECKPOINT_MS to the previous save. */
export function nextSaveDelay(now: number, lastSavedAt: number): number {
  return Math.max(QUIET_MS, lastSavedAt + CHECKPOINT_MS - now);
}

