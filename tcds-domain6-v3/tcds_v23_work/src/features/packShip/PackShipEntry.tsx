import { useSearchParams } from 'react-router-dom';
import type { CapturePolicyAuthority } from '../../lib/scanning/workflow/policy/CapturePolicyAuthority';
import { PackShipScreen } from './PackShipScreen';
import { PackShipQueueScreen } from './PackShipQueueScreen';

/** Existing task detail remains untouched. No taskId means a secure queue, not an error. */
export function PackShipEntry({ capturePolicyAuthority }: {capturePolicyAuthority?:CapturePolicyAuthority}) {
  const [params] = useSearchParams();
  return params.get('taskId')
    ? <PackShipScreen capturePolicyAuthority={capturePolicyAuthority}/>
    : <PackShipQueueScreen/>;
}
