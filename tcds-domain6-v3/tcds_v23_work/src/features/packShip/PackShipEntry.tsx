import { useEffect } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { CapturePolicyAuthority } from '../../lib/scanning/workflow/policy/CapturePolicyAuthority';
import { PackShipScreen } from './PackShipScreen';
import { PackShipQueueScreen } from './PackShipQueueScreen';

const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The packing task reference handed over by Pick completion, if it is a well-formed task id. */
export function pickHandoffTaskId(state: unknown): string | null {
  const value = state && typeof state === 'object' ? (state as { packingTaskId?: unknown }).packingTaskId : undefined;
  return typeof value === 'string' && TASK_ID.test(value) ? value : null;
}

/**
 * Existing scanned task workflow remains unchanged; absent taskId goes to queue.
 * Pick-to-Pack: a valid packingTaskId handed over by Pick completion opens that task's existing detail route
 * (navigation only: the backend re-checks access, and opening never claims). Anything else shows the queue.
 */
export function PackShipEntry({ capturePolicyAuthority }: { capturePolicyAuthority?: CapturePolicyAuthority }) {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const taskId = params.get('taskId');
  const handoff = taskId ? null : pickHandoffTaskId(location.state);

  useEffect(() => {
    // replace: the handoff is consumed, so Back does not bounce through it again.
    if (handoff) navigate(`/pack-ship?taskId=${encodeURIComponent(handoff)}`, { replace: true, state: null });
  }, [handoff, navigate]);

  if (taskId) return <PackShipScreen capturePolicyAuthority={capturePolicyAuthority} />;
  if (handoff) return null;
  return <PackShipQueueScreen />;
}
