import { useEffect, useState } from 'react';
import { ArrowsClockwise, Bell, CalendarBlank, Clock, Users } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Icon, type IconComponent } from '@/components/ui/icon';
import { Skeleton } from '@/components/ui/skeleton';
import { Status } from '@/components/ui/status';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useResource } from '@/features/admin-center/hooks';
import { Shell, Unavailable, td, th } from '@/features/admin-center/ui';
import { getAlertInbox, type InboxAlert } from './api';

const REFRESH_MS = 20_000;
const DAY_MS = 86_400_000;
/** Alerts newer than the last visit are marked «Nueva»; the mark is per organization and per browser. */
const seenKey = (organizationId: string) => `north.alerts.seen.${organizationId}`;

type T = ReturnType<typeof useI18n>['t'];
const label = (t: T, group: string, code: string | null) => {
  const key = `pm.${group}.${code ?? 'sin-dato'}`;
  const text = t(key as never);
  return text === key ? (code ?? '—') : text;
};

function Kpi({ title, value, icon }: { title: string; value: number; icon: IconComponent }) {
  return (
    <div className="np-card flex min-w-0 items-start justify-between gap-2 p-3.5">
      <div className="min-w-0">
        <p className="ui-label pb-1">{title}</p>
        <p className="font-display text-2xl font-semibold tabular-nums text-text">{value}</p>
      </div>
      <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-active text-text-secondary max-sm:hidden"><Icon icon={icon} size="sm" /></div>
    </div>
  );
}

function ago(at: string, now: number, locale: string) {
  const seconds = Math.round((new Date(at).getTime() - now) / 1000);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  for (const [unit, size] of [['day', 86_400], ['hour', 3_600], ['minute', 60]] as const) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(seconds, 'second');
}

function Body({ alerts, seenBefore, checkedAt }: { alerts: InboxAlert[]; seenBefore: number; checkedAt: number }) {
  const { t, locale } = useI18n();
  const date = (value: string) => new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const today = new Date(checkedAt).setHours(0, 0, 0, 0);
  const since = (from: number) => alerts.filter((a) => new Date(a.at).getTime() >= from).length;
  return (
    <>
      <section aria-label={t('ai.title')} className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi title={t('ai.kpi.today')} value={since(today)} icon={Bell} />
        <Kpi title={t('ai.kpi.week')} value={since(checkedAt - 7 * DAY_MS)} icon={CalendarBlank} />
        <Kpi title={t('ai.kpi.total')} value={alerts.length} icon={Clock} />
        <Kpi title={t('ai.kpi.people')} value={new Set(alerts.map((a) => a.code ?? a.name)).size} icon={Users} />
      </section>
      <section className="np-card space-y-3 p-4">
        <h2 className="text-sm font-semibold text-text">{t('ai.list')}</h2>
        <div className="max-h-[32rem] overflow-auto rounded-lg border border-border">
          <table className="w-full min-w-[44rem] border-collapse">
            <thead className="sticky top-0 bg-surface"><tr>
              {['at', 'ago', 'name', 'code', 'role', 'channel'].map((column) => <th key={column} scope="col" className={th}>{t(`ai.col.${column}` as never)}</th>)}
            </tr></thead>
            <tbody>
              {alerts.map((a) => {
                const fresh = new Date(a.at).getTime() > seenBefore;
                return (
                  <tr key={a.id} className={cn(fresh && 'bg-accent/5')}>
                    <td className={cn(td, 'whitespace-nowrap')}>
                      <span className="inline-flex items-center gap-2">{date(a.at)}{fresh ? <Status tone="pending">{t('ai.new')}</Status> : null}</span>
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-text-secondary')}>{ago(a.at, checkedAt, locale)}</td>
                    <td className={cn(td, 'font-medium')}>{a.name ?? '—'}</td>
                    <td className={cn(td, 'mono-data')}>{a.code ?? '—'}</td>
                    <td className={td}>{label(t, 'role', a.role)}</td>
                    <td className={td}>{label(t, 'channel', a.deliveryChannel)}</td>
                  </tr>
                );
              })}
              {!alerts.length ? <tr><td className={td} colSpan={6}>{t('ai.empty')}</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/** Project-1D test alerts as they arrive (CORECROW alert inbox, `research.metrics.read`). Polls while the screen is open. */
export function AlertInboxScreen({ organizationId }: { organizationId: string }) {
  const { t, locale } = useI18n();
  const inbox = useResource(() => getAlertInbox(organizationId), [organizationId]);
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  // What counted as seen when the screen opened; the newest alert becomes «seen» for the next visit.
  const [seenBefore] = useState(() => Number(localStorage.getItem(seenKey(organizationId)) ?? 0));
  const reload = inbox.reload;
  useEffect(() => {
    const timer = window.setInterval(() => { void reload().then(() => setCheckedAt(Date.now())); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [reload]);
  const newest = inbox.data?.[0]?.at;
  useEffect(() => {
    if (newest) localStorage.setItem(seenKey(organizationId), String(new Date(newest).getTime()));
  }, [newest, organizationId]);
  return (
    <Shell title={t('ai.title')} hint={t('ai.hint')}>
      {inbox.status === 'forbidden' ? (
        <Unavailable tone="forbidden" title={t('ai.forbidden')} body={t('ai.forbiddenBody')} needs="research.metrics.read" />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-text-muted">{t('ai.auto', { time: new Date(checkedAt).toLocaleTimeString(locale, { timeStyle: 'short' }) })}</p>
            <Button size="sm" variant="ghost" onClick={() => void reload().then(() => setCheckedAt(Date.now()))}><ArrowsClockwise className="size-3.5" />{t('access.refresh')}</Button>
          </div>
          {inbox.status === 'error' && !inbox.data ? <p role="alert" className="text-xs text-error-text">{inbox.error}</p> : null}
          {inbox.data ? <Body alerts={inbox.data} seenBefore={seenBefore} checkedAt={checkedAt} /> : inbox.status === 'loading' ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
          ) : null}
        </>
      )}
    </Shell>
  );
}
