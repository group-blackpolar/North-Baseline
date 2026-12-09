import { useViewsEditor } from './ViewsEditorContext';
import { useI18n } from '@/lib/i18n';
import { newId } from '@/features/admin/contentDocument';
import { getText } from './inspectorText';
import type { AnyComponent } from './inspectorText';

export function ListFields({
  component,
  sectionId,
  locale,
}: {
  component: AnyComponent;
  sectionId: string;
  locale: string;
}) {
  const { updateComponentProps } = useViewsEditor();
  const { t } = useI18n();
  const items = (component.props.items as Array<{ id: string; text: unknown }> | undefined) ?? [];
  const initial = items.map((item) => getText(item.text, locale)).join('\n');

  return (
    <label className="block text-xs font-medium text-text-secondary">
      {t('views.list.items')}
      <textarea
        defaultValue={initial}
        rows={4}
        onChange={(e) => {
          // Committed on every keystroke so the canvas follows the typing (undo coalesces by key); ids are kept by position.
          const next = e.target.value
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line, index) => ({ id: items[index]?.id ?? newId(), text: { [locale]: line } }));
          updateComponentProps(sectionId, component.id, { items: next });
        }}
        className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm"
      />
    </label>
  );
}

/** Definition list: one "term: description" per line. Ids (and the icon/tone of an item) are kept by position while typing. */
export function DefinitionListFields({ component, sectionId, locale }: { component: AnyComponent; sectionId: string; locale: string }) {
  const { updateComponentProps } = useViewsEditor();
  const { t } = useI18n();
  const items = (component.props.items as Array<{ id: string; term: unknown; text: unknown; icon?: string; tone?: string }> | undefined) ?? [];
  const initial = items.map((item) => `${getText(item.term, locale)}: ${getText(item.text, locale)}`).join('\n');
  return (
    <label className="block text-xs font-medium text-text-secondary">
      {t('st.defs.items')}
      <textarea
        defaultValue={initial}
        rows={6}
        onChange={(e) => {
          const next = e.target.value.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 12).map((line, index) => {
            const cut = line.indexOf(':');
            const term = (cut < 0 ? line : line.slice(0, cut)).trim() || line;
            const text = (cut < 0 ? '' : line.slice(cut + 1)).trim() || term;
            const previous = items[index];
            return { id: previous?.id ?? newId(), ...(previous?.icon ? { icon: previous.icon } : {}), ...(previous?.tone ? { tone: previous.tone } : {}), term: { [locale]: term }, text: { [locale]: text } };
          });
          if (next.length) updateComponentProps(sectionId, component.id, { items: next });
        }}
        className="mt-1 w-full rounded-md border border-border-control bg-background p-2 text-sm"
      />
      <span className="mt-1 block text-[11px] font-normal text-text-muted">{t('st.defs.hint')}</span>
    </label>
  );
}
