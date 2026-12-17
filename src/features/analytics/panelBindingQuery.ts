import { retryBusy } from '@/lib/retryBusy';
import { ApiError, apiRequest } from '@/lib/api';
import { pollJob } from '@/lib/pollJob';
import type { DatasetQueryFilter, DatasetQueryResponse } from './datasetQuery';

export type PanelBindingFilterDefinition = {
  fieldId: string;
  key: string;
  displayName: Record<string, string>;
  type: 'TEXT' | 'INTEGER' | 'DECIMAL' | 'BOOLEAN' | 'DATE' | 'DATETIME' | 'TIME';
  operators: DatasetQueryFilter['operator'][];
};

/** Reader-chosen paging/sorting; CORECROW re-validates every key against the binding's own outputs. */
export type BindingRuntimeOptions = {
  sort?: { key: string; direction: 'ASC' | 'DESC' };
  offset?: number;
  limit?: number;
  search?: string;
  compare?: boolean;
  /** Skip CORECROW's short-lived result cache (set after an explicit refresh). */
  fresh?: boolean;
};

export type PanelBindingQueryResult = DatasetQueryResponse & {
  bindingId: string;
  filterDefinitions: PanelBindingFilterDefinition[];
  totalRows?: number;
  comparison?: { period: { from: string; to: string }; previousPeriod: { from: string; to: string }; rows: Array<Record<string, string | number | boolean | null>> };
};

function pathSegment(value: string): string {
  return encodeURIComponent(value);
}

/**
 * Executes the server-owned query associated with a published panel binding.
 * The document supplies only the binding reference; CORECROW resolves the
 * dataset and query definition, authorizes the panel, and limits filters.
 */
export function queryPanelAnalyticsBinding(
  organizationId: string,
  panelId: string,
  bindingId: string,
  filters: DatasetQueryFilter[] = [],
  signal?: AbortSignal,
  options: BindingRuntimeOptions = {},
): Promise<PanelBindingQueryResult> {
  return retryBusy(() => apiRequest<PanelBindingQueryResult>(
    `/v1/organizations/${pathSegment(organizationId)}/panels/${pathSegment(panelId)}/analytics-bindings/${pathSegment(bindingId)}/results`,
    { method: 'POST', body: JSON.stringify({ filters, ...options }), signal },
  ), signal);
}

export const EXPORT_MIN_ROWS = 100;

export type ExportRequest = {
  format: 'csv' | 'xlsx';
  /** Between EXPORT_MIN_ROWS and the total of matching rows; CORECROW re-validates it against the real total. */
  count: number;
  filters?: DatasetQueryFilter[];
  sort?: { key: string; direction: 'ASC' | 'DESC' };
  search?: string;
  columns?: Array<{ key: string; label: string }>;
};

export type ExportResult = { format: 'csv' | 'xlsx'; filename: string; mime: string; total: number; rows: number; contentBase64: string };

type ExportJobStatus = { status: 'RUNNING' | 'DONE' | 'FAILED'; elapsedMs: number; result?: ExportResult; error?: { code: string; message: string } };

/**
 * Audited, server-built CSV/XLSX of one published binding for the reader's current selection. The export runs in the
 * background on CORECROW (a large one takes about a minute, longer than the proxy keeps a request open): this starts it
 * and asks for it every two seconds until the file is ready.
 */
export async function exportPanelAnalyticsBinding(organizationId: string, panelId: string, bindingId: string, request: ExportRequest, signal?: AbortSignal): Promise<ExportResult> {
  const org = `/v1/organizations/${pathSegment(organizationId)}`;
  const { jobId } = await apiRequest<{ jobId: string }>(
    `${org}/panels/${pathSegment(panelId)}/analytics-bindings/${pathSegment(bindingId)}/export-jobs`,
    { method: 'POST', body: JSON.stringify({ filters: [], ...request }), signal },
  );
  const job = await pollJob(() => apiRequest<ExportJobStatus>(`${org}/analytics-export-jobs/${pathSegment(jobId)}`, { signal }), { signal });
  if (job.status === 'DONE' && job.result) return job.result;
  // A reason meant for the reader (4xx) is shown as is; anything else becomes the generic message.
  throw new ApiError(job.error?.code === 'EXPORT_FAILED' || !job.error ? 500 : 422, job.error?.message ?? '', job.error?.code);
}
