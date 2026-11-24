import { useEffect, useRef } from 'react';
import { useViewsEditor } from './ViewsEditorContext';
import { nextSaveDelay } from './autosavePolicy';

export function useViewsAutosave() {
  const { selection, activeDocument, isDirty, saveNow, saveStatus } = useViewsEditor();
  const timer = useRef<number | null>(null);
  const lastSavedAt = useRef(0);
  const save = () => saveNow().then((ok) => { if (ok) lastSavedAt.current = Date.now(); return ok; });

  useEffect(() => {
    if (!selection.panelId || !activeDocument || !isDirty) return;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { void save(); }, nextSaveDelay(Date.now(), lastSavedAt.current));
    return () => { if (timer.current) window.clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `save` only closes over refs and the stable saveNow
  }, [selection.panelId, activeDocument, isDirty, saveNow]);

  // Leaving the tab/window flushes pending changes immediately so the checkpoint policy never risks losing work.
  const pending = useRef(false);
  pending.current = Boolean(selection.panelId && activeDocument && isDirty);
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden' && pending.current) void saveNow(); };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('pagehide', flush); };
  }, [saveNow]);

  // Different view: drop the timer so the previous document is never saved into the new one.
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); lastSavedAt.current = 0; }, [selection.panelId]);

  return { saveStatus };
}
