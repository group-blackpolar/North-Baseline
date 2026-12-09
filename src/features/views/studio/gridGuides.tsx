// Optional guide overlay for the Studio canvas: the 12 columns and the real row tracks of a section, with the limits a widget can have.
// Purely visual (pointer-events: none), never part of the document. The preference is per browser, not per page.
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { useI18n } from '@/lib/i18n';
import { MAX_HEIGHT, COLUMNS } from './grid';
import { readMetrics } from './geometry';

const KEY = 'north.studio.gridGuides';
const listeners = new Set<() => void>();
let enabled = true; // on by default: it is the way to see the 12 columns, the rows and the size limits
try { enabled = window.localStorage.getItem(KEY) !== '0'; } catch { /* storage unavailable: guides start off */ }

export const setGridGuides = (value: boolean) => {
  enabled = value;
  try { window.localStorage.setItem(KEY, value ? '1' : '0'); } catch { /* not persisted */ }
  listeners.forEach((listener) => listener());
};
export function useGridGuides(): boolean {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => enabled, () => false);
}

export function GridGuides({ grid, gapClass }: { grid: HTMLElement | null; gapClass: string }) {
  const { t } = useI18n();
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number; tracks: number[]; gap: number } | null>(null);
  useLayoutEffect(() => {
    if (!grid) return;
    const measure = () => {
      const metrics = readMetrics(grid);
      setBox({ left: grid.offsetLeft, top: grid.offsetTop, width: grid.offsetWidth, height: grid.offsetHeight, tracks: metrics.tracks, gap: metrics.gap });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    for (const child of Array.from(grid.children)) observer.observe(child);
    const mutations = new MutationObserver(measure);
    mutations.observe(grid, { childList: true });
    return () => { observer.disconnect(); mutations.disconnect(); };
  }, [grid]);
  // Re-measure after fonts/layout settle (auto rows depend on content).
  useEffect(() => { const id = window.setTimeout(() => grid && setBox((current) => current && { ...current, height: grid.offsetHeight, tracks: readMetrics(grid).tracks }), 250); return () => window.clearTimeout(id); }, [grid]);
  if (!box) return null;
  let top = 0;
  const lines = box.tracks.map((track) => { const y = top + track; top = y + box.gap; return y; });
  const minRow = box.tracks.length ? Math.round(Math.min(...box.tracks)) : 32;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute z-30" style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>
      <div className={`absolute inset-0 grid grid-cols-12 ${gapClass}`}>
        {Array.from({ length: COLUMNS }, (_, index) => (
          <div key={index} className="relative border-x border-accent/40 bg-accent/10">
            <span className="absolute -top-4 left-0 right-0 text-center text-[9px] font-medium text-accent/70">{index + 1}</span>
          </div>
        ))}
      </div>
      {lines.map((y, index) => <div key={index} className="absolute inset-x-0 border-t border-dashed border-accent/40" style={{ top: y }} />)}
      <div className="absolute -bottom-5 left-0 text-[10px] text-accent/80">{t('st.canvas.gridLegend', { rows: box.tracks.length, min: minRow, max: MAX_HEIGHT })}</div>
    </div>
  );
}
