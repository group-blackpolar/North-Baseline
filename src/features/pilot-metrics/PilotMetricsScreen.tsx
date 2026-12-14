import { useState } from 'react';
import { ArrowsClockwise, Bell, ChartBar, CheckCircle, ClipboardText, DownloadSimple, FileText, Smiley, Timer, UserPlus, Users, WarningCircle } from '@phosphor-icons/react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { NorthChartTooltip } from '@/components/charts';
import { DashboardCard } from '@/components/dashboard/primitives';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Icon, type IconComponent } from '@/components/ui/icon';
import { Skeleton } from '@/components/ui/skeleton';
import { Status } from '@/components/ui/status';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useResource } from '@/features/admin-center/hooks';
import { SectionTabs, Shell, Unavailable, invalidateOrganization, td, th } from '@/features/admin-center/ui';
import { fillDays } from './fillDays';
import { exportPilotMetrics, getPilotMetrics, saveExport, type ConsentState, type MetricsTable, type PilotMetrics, type Tally } from './api';

type T = ReturnType<typeof useI18n>['t'];
/** Server codes → visible labels. Unknown codes are shown as they come (never hidden). */
const label = (t: T, group: string, code: string | null) => {
  const key = `pm.${group}.${code ?? 'sin-dato'}`;
  const text = t(key as never);
  return text === key ? (code ?? '—') : text;
};

function Kpi({ title, value, icon, hint }: { title: string; value: string | number | null; icon: IconComponent; hint?: string }) {
  return (
    <div className="np-card flex min-w-0 items-start justify-between gap-2 p-3.5">
      <div className="min-w-0">
        <p className="ui-label pb-1">{title}</p>
        <p className="font-display text-2xl font-semibold tabular-nums text-text">{value ?? '—'}</p>
        {hint ? <p className="mt-0.5 text-[11px] text-text-muted">{hint}</p> : null}
      </div>
      <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-active text-text-secondary max-sm:hidden"><Icon icon={icon} size="sm" /></div>
    </div>
  );
}

/** One measure per row, labelled directly (single series: no legend). The bar is proportional to the largest value. */
function BarList({ tally, group, t }: { tally: Tally; group: string; t: T }) {
  const rows = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(([, n]) => n));
  if (!rows.length) return <p className="text-xs text-text-secondary">{t('pm.empty')}</p>;
  return (
    <ul className="space-y-2">
      {rows.map(([code, n]) => (
        <li key={code} className="grid grid-cols-[minmax(6rem,9rem)_1fr_2.5rem] items-center gap-2 text-xs">
          <span className="truncate text-text-secondary">{label(t, group, code)}</span>
          <span className="h-2 rounded-r-full bg-surface-hover" aria-hidden="true"><span className="block h-2 rounded-r-full bg-accent" style={{ width: `${(n / max) * 100}%` }} /></span>
          <span className="text-right tabular-nums text-text">{n}</span>
        </li>
      ))}
    </ul>
  );
}

const consentTone = (state: ConsentState) => (state === 'ACTIVE' ? 'active' : state === 'REVOKED' ? 'error' : state === 'OUTDATED' ? 'pending' : 'neutral');

function ExportButton({ organizationId }: { organizationId: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [table, setTable] = useState<MetricsTable>('participants');
  const [format, setFormat] = useState<'csv' | 'xlsx'>('xlsx');
  const [names, setNames] = useState(false);
  const [state, setState] = useState<{ status: 'idle' | 'working' | 'done' | 'error'; message?: string }>({ status: 'idle' });
  const submit = async () => {
    setState({ status: 'working' });
    try {
      const file = await exportPilotMetrics(organizationId, { table, format, names: table === 'participants' && names });
      saveExport(file);
      setState({ status: 'done', message: t('pm.export.done', { n: file.rows, file: file.filename }) });
    } catch (error) {
      setState({ status: 'error', message: error instanceof ApiError ? error.message : t('pm.export.error') });
    }
  };
  const radio = <V extends string>(name: string, value: V, current: V, set: (v: V) => void, text: string) => (
    <label className={cn('flex flex-1 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm', current === value ? 'border-accent bg-accent/5 text-text' : 'border-border text-text-secondary hover:bg-surface-hover')}>
      <input type="radio" name={name} className="accent-(--color-accent)" checked={current === value} onChange={() => set(value)} disabled={state.status === 'working'} />{text}
    </label>
  );
  return (
    <>
      <Button size="sm" variant="accent" onClick={() => { setState({ status: 'idle' }); setOpen(true); }}><DownloadSimple />{t('pm.export')}</Button>
      <Dialog open={open} onOpenChange={setOpen} title={t('pm.export.title')} size="sm" footer={
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => setOpen(false)}>{t('common.close')}</Button>
          <Button size="sm" variant="accent" onClick={() => void submit()} disabled={state.status === 'working'}><DownloadSimple />{state.status === 'working' ? t('pm.export.working') : t('pm.export.confirm')}</Button>
        </div>
      }>
        <div className="space-y-4 text-sm">
          <fieldset className="space-y-1.5"><legend className="text-xs font-medium text-text-muted">{t('pm.export.table')}</legend>
            <div className="grid grid-cols-1 gap-2">{radio('pm-table', 'participants', table, setTable, t('pm.tab.participants'))}{radio('pm-table', 'summary', table, setTable, t('pm.export.summary'))}{radio('pm-table', 'audit', table, setTable, t('pm.tab.audit'))}</div>
          </fieldset>
          <fieldset className="space-y-1.5"><legend className="text-xs font-medium text-text-muted">{t('pm.export.format')}</legend>
            <div className="flex gap-2">{radio('pm-format', 'xlsx', format, setFormat, 'Excel (.xlsx)')}{radio('pm-format', 'csv', format, setFormat, 'CSV (.csv)')}</div>
          </fieldset>
          {table === 'participants' ? (
            <label className="flex items-start gap-2 text-xs text-text-secondary">
              <input type="checkbox" className="mt-0.5 accent-(--color-accent)" checked={names} onChange={(event) => setNames(event.target.checked)} />
              <span>{t('pm.export.names')}<span className="block text-text-muted">{t('pm.export.namesHint')}</span></span>
            </label>
          ) : null}
          {state.status === 'done' ? <p role="status" className="flex items-center gap-1.5 text-success-text"><CheckCircle className="size-4" aria-hidden="true" />{state.message}</p> : null}
          {state.status === 'error' ? <p role="alert" className="flex items-center gap-1.5 text-error-text"><WarningCircle className="size-4" aria-hidden="true" />{state.message}</p> : null}
        </div>
      </Dialog>
    </>
  );
}

function Body({ m }: { m: PilotMetrics }) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<'participants' | 'audit'>('participants');
  const [showNames, setShowNames] = useState(false);
  const seconds = (value: number | null) => (value === null ? null : `${Math.round(value * 10) / 10} s`);
  const date = (value: string) => new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const day = (value: string) => new Date(`${value}T12:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const total = m.totals;
  const signups = fillDays(m.signupsByDay, m.generatedAt);
  return (
    <>
      <section aria-label={t('pm.summary')} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi title={t('pm.kpi.participants')} value={total.participants} icon={Users} hint={t('pm.kpi.publicHint', { n: total.registeredPublicly })} />
        <Kpi title={t('pm.kpi.consent')} value={total.consentActive} icon={ClipboardText} hint={t('pm.kpi.revokedHint', { n: total.consentRevoked })} />
        <Kpi title={t('pm.kpi.incidents')} value={total.incidents} icon={FileText} hint={t('pm.kpi.evidenceHint', { n: total.evidenceFiles })} />
        <Kpi title={t('pm.kpi.alerts')} value={total.alerts} icon={Bell} hint={t('pm.kpi.deliveredHint', { n: total.alertsDelivered })} />
        <Kpi title={t('pm.kpi.sus')} value={m.susAverage} icon={Smiley} hint={t('pm.kpi.susHint', { n: total.susResponses })} />
      </section>

      <div className="grid gap-4 xl:grid-cols-3">
        <DashboardCard title={t('pm.card.signups')} description={t('pm.card.signupsHint')} className="xl:col-span-2">
          {m.signupsByDay.length ? (
            <div className="h-48" role="img" aria-label={t('pm.card.signupsAria', { n: m.signupsByDay.reduce((a, b) => a + b.count, 0) })}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={signups} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                  <XAxis dataKey="date" tickFormatter={day} minTickGap={24} stroke="var(--color-text-secondary)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} stroke="var(--color-text-secondary)" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: 'var(--color-surface-hover)' }} content={<NorthChartTooltip labelFormat={(value) => day(String(value))} />} />
                  <Bar dataKey="count" name={t('pm.card.signups')} fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="text-xs text-text-secondary">{t('pm.empty')}</p>}
        </DashboardCard>
        <DashboardCard title={t('pm.card.times')} description={t('pm.card.timesHint')}>
          <dl className="grid grid-cols-2 gap-3">
            {([['pm.time.delivery', m.medianAlertDeliverySeconds, Bell], ['pm.time.capture', m.medianCaptureSeconds, Timer], ['pm.time.alerta', m.taskMedianSeconds.alerta, Timer], ['pm.time.evidencia', m.taskMedianSeconds.evidencia, Timer], ['pm.time.apoyo', m.taskMedianSeconds.apoyo, Timer]] as const).map(([key, value, icon]) => (
              <div key={key} className="rounded-lg bg-surface-hover/60 p-2.5">
                <dt className="flex items-center gap-1 text-[11px] text-text-muted"><Icon icon={icon} size="xs" />{t(key)}</dt>
                <dd className="font-display text-lg font-semibold tabular-nums text-text">{seconds(value) ?? '—'}</dd>
              </div>
            ))}
          </dl>
        </DashboardCard>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <DashboardCard title={t('pm.card.role')}><BarList tally={m.byRole} group="role" t={t} /></DashboardCard>
        <DashboardCard title={t('pm.card.age')}><BarList tally={m.byAgeRange} group="age" t={t} /></DashboardCard>
        <DashboardCard title={t('pm.card.gender')}><BarList tally={m.byGender} group="gender" t={t} /></DashboardCard>
        <DashboardCard title={t('pm.card.consent')}><BarList tally={m.byConsent} group="consent" t={t} /></DashboardCard>
        <DashboardCard title={t('pm.card.channel')}><BarList tally={m.alertsByChannel} group="channel" t={t} /></DashboardCard>
      </div>

      <section className="np-card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionTabs label={t('pm.tabs')} value={tab} onChange={setTab} tabs={[{ id: 'participants', label: t('pm.tab.participants'), icon: Users, badge: m.participants.length }, { id: 'audit', label: t('pm.tab.audit'), icon: ChartBar, badge: m.audit.length }]} />
          {tab === 'participants' ? (
            <label className="flex items-center gap-2 text-xs text-text-secondary"><input type="checkbox" className="accent-(--color-accent)" checked={showNames} onChange={(event) => setShowNames(event.target.checked)} />{t('pm.showNames')}</label>
          ) : null}
        </div>
        <div className="max-h-[28rem] overflow-auto rounded-lg border border-border">
          {tab === 'participants' ? (
            <table className="w-full min-w-[56rem] border-collapse">
              <thead className="sticky top-0 bg-surface"><tr>
                {['code', ...(showNames ? ['name'] : []), 'role', 'age', 'gender', 'registered', 'consent', 'incidents', 'evidence', 'alerts', 'sus'].map((column) => <th key={column} scope="col" className={th}>{t(`pm.col.${column}` as never)}</th>)}
              </tr></thead>
              <tbody>
                {m.participants.map((p) => (
                  <tr key={p.code}>
                    <td className={cn(td, 'mono-data')}>{p.code}</td>
                    {showNames ? <td className={td}>{p.name ?? '—'}</td> : null}
                    <td className={td}>{label(t, 'role', p.role)}</td>
                    <td className={td}>{label(t, 'age', p.ageRange)}</td>
                    <td className={td}>{label(t, 'gender', p.gender)}</td>
                    <td className={cn(td, 'whitespace-nowrap')}>{date(p.registeredAt)}</td>
                    <td className={td}><Status tone={consentTone(p.consent)}>{label(t, 'consent', p.consent)}</Status></td>
                    <td className={cn(td, 'tabular-nums')}>{p.incidents}</td>
                    <td className={cn(td, 'tabular-nums')}>{p.evidenceFiles}</td>
                    <td className={cn(td, 'tabular-nums')}>{p.alertsDelivered}/{p.alerts}</td>
                    <td className={cn(td, 'tabular-nums')}>{p.susScore ?? '—'}</td>
                  </tr>
                ))}
                {!m.participants.length ? <tr><td className={td} colSpan={11}>{t('pm.noParticipants')}</td></tr> : null}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[40rem] border-collapse">
              <thead className="sticky top-0 bg-surface"><tr>{['at', 'action', 'actor', 'type'].map((column) => <th key={column} scope="col" className={th}>{t(`pm.col.${column}` as never)}</th>)}</tr></thead>
              <tbody>
                {m.audit.map((row, index) => (
                  <tr key={`${row.at}-${index}`}>
                    <td className={cn(td, 'whitespace-nowrap')}>{date(row.at)}</td>
                    <td className={cn(td, 'mono-data')}>{row.action}</td>
                    <td className={td}>{row.actor ?? (row.staff ? t('pm.staff') : '—')}</td>
                    <td className={td}>{row.targetType ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <p className="text-[11px] text-text-muted">{t('pm.footer', { date: date(m.generatedAt) })}</p>
    </>
  );
}

/** Project-1D pilot metrics (CORECROW ADR 038). CORECROW authorizes (`research.metrics.read`) and never sends record content. */
export function PilotMetricsScreen({ organizationId }: { organizationId: string }) {
  const { t } = useI18n();
  const metrics = useResource(() => getPilotMetrics(organizationId), [organizationId]);
  const refresh = () => { invalidateOrganization(organizationId); void metrics.reload(); };
  return (
    <Shell title={t('pm.title')} hint={t('pm.hint')}>
      {metrics.status === 'forbidden' ? (
        <Unavailable tone="forbidden" title={t('pm.forbidden')} body={t('pm.forbiddenBody')} needs="research.metrics.read" />
      ) : (
        <>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={refresh}><ArrowsClockwise className="size-3.5" />{t('access.refresh')}</Button>
            {metrics.data ? <ExportButton organizationId={organizationId} /> : null}
          </div>
          {metrics.status === 'error' && !metrics.data ? <p role="alert" className="text-xs text-error-text">{metrics.error}</p> : null}
          {metrics.data ? <Body m={metrics.data} /> : metrics.status === 'loading' ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
          ) : null}
          {metrics.data && metrics.data.totals.participants === 0 ? <p className="text-xs text-text-secondary"><Icon icon={UserPlus} size="xs" /> {t('pm.noParticipants')}</p> : null}
        </>
      )}
    </Shell>
  );
}
