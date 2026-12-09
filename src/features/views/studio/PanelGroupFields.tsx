import { useI18n } from '@/lib/i18n';
import { useViewsEditor } from '../ViewsEditorContext';
import { findComponent, groupableComponents, PANEL_GROUP_MAX, PANEL_GROUP_MIN, type Component } from './documentOps';
import { componentLabelKey } from './labels';
import { TextField } from './fields';

type Item = { componentId: string; label: Record<string, string>; weight?: number };

/** Panel group: pick which components of the same section it shows (2 to 6). The members keep their own cell but are drawn only inside the group. */
export function PanelGroupFields({ component, sectionId, locale }: { component: Component; sectionId: string; locale: string }) {
  const { t } = useI18n();
  const { activeDocument, updateComponentProps } = useViewsEditor();
  const found = activeDocument ? findComponent(activeDocument, component.id) : null;
  if (!found) return null;
  const items = (component.props.items as Item[] | undefined) ?? [];
  const chosen = new Set(items.map((item) => item.componentId));
  const candidates = groupableComponents(found.section, component.id);
  const title = ((component.props.title as Record<string, string> | undefined) ?? {})[locale] ?? '';
  const toggle = (candidate: Component, on: boolean) => {
    const next = candidates.filter((item) => (item.id === candidate.id ? on : chosen.has(item.id)));
    if (next.length < PANEL_GROUP_MIN || next.length > PANEL_GROUP_MAX) return;
    const nextItems = next.map((item): Item => items.find((existing) => existing.componentId === item.id) ?? { componentId: item.id, label: { [locale]: t(componentLabelKey(item.type)) } });
    updateComponentProps(sectionId, component.id, { items: nextItems });
  };
  return (
    <>
      <TextField label={t('st.prop.title')} value={title} maxLength={120} onChange={(value) => {
        const current = { ...((component.props.title as Record<string, string> | undefined) ?? {}) };
        if (value.trim()) current[locale] = value; else delete current[locale];
        updateComponentProps(sectionId, component.id, { title: Object.keys(current).length ? current : undefined });
      }} />
      <fieldset className="space-y-1">
        <legend className="text-xs font-medium text-text-secondary">{t('st.group.members')}</legend>
        {candidates.map((candidate) => {
          const on = chosen.has(candidate.id);
          const blocked = on ? chosen.size <= PANEL_GROUP_MIN : chosen.size >= PANEL_GROUP_MAX;
          return (
            <label key={candidate.id} className="flex min-h-8 items-center gap-2 text-xs text-text">
              <input type="checkbox" checked={on} disabled={blocked} onChange={(event) => toggle(candidate, event.target.checked)} />
              <span className="truncate">{t(componentLabelKey(candidate.type))}</span>
            </label>
          );
        })}
        <p className="text-[11px] leading-4 text-text-muted">{t('st.group.hint', { min: PANEL_GROUP_MIN, max: PANEL_GROUP_MAX })}</p>
      </fieldset>
    </>
  );
}
