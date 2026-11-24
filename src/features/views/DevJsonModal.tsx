import { useMemo, useState } from 'react';
import { DialogFrame } from '@/components/ui/dialog';
import { useViewsEditor } from './ViewsEditorContext';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { hasUnsafeContent } from '@/features/admin/contentDocument';
import { diffDocuments } from './studio/docDiff';
import { buildEnvelope, parseEnvelope, stripMissingBindings } from './studio/viewEnvelope';

/** JSON of the view: read it, export it as a file, or import a file/pasted text as the DRAFT (dry run first; never publishes). */
export function DevJsonModal({ bindingIds = [] }: { bindingIds?: ReadonlyArray<string> }) {
  const { modal, setModal, activeDocument, activePanel, commit } = useViewsEditor();
  const { t, locale } = useI18n();
  const [text, setText] = useState('');
  const [strip, setStrip] = useState(false);
  const [applied, setApplied] = useState(false);
  const result = useMemo(() => (text.trim() ? parseEnvelope(text, { availableBindingIds: bindingIds, isUnsafe: hasUnsafeContent }) : null), [text, bindingIds]);
  if (!modal || modal.type !== 'dev_json') return null;

  const name = activePanel ? activePanel.name[locale] ?? Object.values(activePanel.name)[0] ?? 'view' : 'view';
  const exportFile = () => {
    if (!activeDocument) return;
    const blob = new Blob([JSON.stringify(buildEnvelope(activeDocument, { name, source: 'draft' }), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name.replace(/[^\p{L}\p{N}_-]+/gu, '-').toLowerCase() || 'view'}.north-view.json`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const imported = result?.ok && result.document ? (strip ? stripMissingBindings(result.document, bindingIds) : result.document) : null;
  const diff = imported ? diffDocuments(activeDocument, imported) : null;
  const blocked = !imported || (result!.missingBindings.length > 0 && !strip);
  const apply = () => { if (imported) { commit(imported); setApplied(true); setText(''); } };

  return (
    <DialogFrame open onOpenChange={(open) => { if (!open) { setModal(null); setText(''); setApplied(false); } }} label={t('views.devJson.title')} size="lg">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-text">{t('views.devJson.title')}</h2>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={exportFile} disabled={!activeDocument}>{t('st.json.export')}</Button>
            <Button variant="outline" size="sm" onClick={() => setModal(null)}>{t('views.cancel')}</Button>
          </div>
        </div>
        <p className="mt-1 text-[11px] text-text-muted">{t('views.devJson.hint')}</p>
        <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-background p-4 font-mono text-[11px] text-text-secondary">
          {JSON.stringify(activeDocument, null, 2)}
        </pre>

        <h3 className="mt-4 text-xs font-semibold text-text">{t('st.json.importTitle')}</h3>
        <p className="mt-1 text-[11px] text-text-muted">{t('st.json.importHint')}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input type="file" accept="application/json,.json" aria-label={t('st.json.file')} className="text-xs"
            onChange={(event) => { const file = event.target.files?.[0]; setApplied(false); if (file) void file.text().then(setText); }} />
        </div>
        <textarea value={text} onChange={(event) => { setText(event.target.value); setApplied(false); }} rows={5} spellCheck={false} aria-label={t('st.json.paste')} placeholder={t('st.json.paste')}
          className="mt-2 w-full rounded-md border border-border-control bg-background p-2 font-mono text-[11px] text-text" />
        {result && !result.ok ? (
          <ul role="alert" className="mt-2 space-y-0.5 text-xs text-error-text">
            {result.issues.map((issue, index) => <li key={index}>{t(`st.json.issue.${issue.code}` as never)}{issue.path ? ` (${issue.path})` : ''}</li>)}
          </ul>
        ) : null}
        {result?.ok && result.missingBindings.length > 0 ? (
          <label className="mt-2 flex items-start gap-2 text-xs text-warning-text">
            <input type="checkbox" checked={strip} onChange={(event) => setStrip(event.target.checked)} className="mt-0.5" />
            <span>{t('st.json.missingBindings', { n: result.missingBindings.length })}</span>
          </label>
        ) : null}
        {diff && !blocked ? (
          <p className="mt-2 text-xs text-text-secondary">{diff.identical ? t('st.json.identical') : t('st.json.summary', { sections: diff.sectionsAdded + diff.sectionsRemoved, components: diff.components.length })}</p>
        ) : null}
        {applied ? <p role="status" className="mt-2 text-xs text-success-text">{t('st.json.applied')}</p> : null}
        <div className="mt-3 flex justify-end">
          <Button size="sm" variant="accent" disabled={blocked || !imported} onClick={apply}>{t('st.json.apply')}</Button>
        </div>
      </div>
    </DialogFrame>
  );
}
