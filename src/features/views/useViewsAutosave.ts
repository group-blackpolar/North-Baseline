import { useEffect, useRef } from 'react';
import { useViewsEditor } from './ViewsEditorContext';

// Every save is a new draft revision on the server, so save when the person pauses (not on every pause in typing) and always when the tab is left.
const DEBOUNCE_MS = 6000;

/** Fase 5: autosave con debounce. Solo dispara `saveNow` cuando hay cambios. */
export function useViewsAutosave() {
  const { selection, activeDocument, isDirty, saveNow, saveStatus } = useViewsEditor();
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!selection.panelId || !activeDocument || !isDirty) return;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void saveNow();
    }, DEBOUNCE_MS);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [selection.panelId, activeDocument, isDirty, saveNow]);

  // Leaving the tab/window flushes pending changes immediately so the longer debounce never risks losing work.
  const pending = useRef(false);
  pending.current = Boolean(selection.panelId && activeDocument && isDirty);
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden' && pending.current) void saveNow(); };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('pagehide', flush); };
  }, [saveNow]);

  // Limpia el timer al cambiar de vista para no guardar el documento anterior.
  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [selection.panelId]);

  return { saveStatus };
}
