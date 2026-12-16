import { apiRequest } from '@/lib/api';

/** CORECROW ADR 038. Counts, declared attributes and codes only: CORECROW never sends record content here. */
const base = (organizationId: string) => `/v1/organizations/${encodeURIComponent(organizationId)}/records/metrics`;

export type Tally = Record<string, number>;
export type ConsentState = 'NONE' | 'ACTIVE' | 'OUTDATED' | 'REVOKED';
export type Participant = {
  code: string; name: string | null; role: string | null; ageRange: string | null; gender: string | null; registeredAt: string;
  consent: ConsentState; incidents: number; evidenceFiles: number; alerts: number; alertsDelivered: number; susScore: number | null;
};
export type PilotMetrics = {
  generatedAt: string;
  totals: { participants: number; registeredPublicly: number; consentActive: number; consentRevoked: number; incidents: number; evidenceFiles: number; alerts: number; alertsDelivered: number; susResponses: number };
  susAverage: number | null; medianCaptureSeconds: number | null; medianAlertDeliverySeconds: number | null;
  taskMedianSeconds: { alerta: number | null; evidencia: number | null; apoyo: number | null };
  byRole: Tally; byAgeRange: Tally; byGender: Tally; byConsent: Tally; alertsByChannel: Tally;
  signupsByDay: Array<{ date: string; count: number }>;
  participants: Participant[];
  audit: Array<{ at: string; action: string; actor: string | null; staff: boolean; targetType: string | null }>;
};
/** One test alert as it reaches North: who sent it and when (CORECROW alert inbox, audited). */
export type InboxAlert = { id: string; at: string; name: string | null; code: string | null; role: string | null; deliveryStatus: string; deliveryChannel: string | null };
export const getAlertInbox = (organizationId: string) =>
  apiRequest<InboxAlert[]>(`/v1/organizations/${encodeURIComponent(organizationId)}/records/alerts/inbox`);

export type MetricsTable = 'participants' | 'summary' | 'audit';
export type MetricsExport = { format: 'csv' | 'xlsx'; filename: string; mime: string; rows: number; contentBase64: string };

export const getPilotMetrics = (organizationId: string) => apiRequest<PilotMetrics>(base(organizationId));
export const exportPilotMetrics = (organizationId: string, input: { table: MetricsTable; format: 'csv' | 'xlsx'; names: boolean }) =>
  apiRequest<MetricsExport>(`${base(organizationId)}/export`, { method: 'POST', body: JSON.stringify(input) });

/** Saves the file CORECROW built (it already neutralised spreadsheet formulas). */
export function saveExport(file: MetricsExport) {
  const bytes = Uint8Array.from(atob(file.contentBase64), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
  const link = Object.assign(document.createElement('a'), { href: url, download: file.filename });
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
