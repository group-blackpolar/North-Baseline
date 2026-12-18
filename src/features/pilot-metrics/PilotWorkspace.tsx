import { AlertInboxScreen } from './AlertInboxScreen';
import { PilotMetricsScreen } from './PilotMetricsScreen';

/**
 * Adapter for a published panel component (`pilot_workspace`): the pilot organization's own view of its metrics or alert inbox.
 * Only an organization that publishes such a view has it; CORECROW refuses the data to any organization without one.
 */
export function PilotWorkspaceHost({ organizationId, props }: { organizationId: string | null | undefined; props: Record<string, unknown> }) {
  if (!organizationId) return null;
  return props.view === 'alerts' ? <AlertInboxScreen key={organizationId} organizationId={organizationId} /> : <PilotMetricsScreen key={organizationId} organizationId={organizationId} />;
}
