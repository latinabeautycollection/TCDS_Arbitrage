export type PackShipQueueScope = 'mine' | 'available';
export interface PackShipQueueItem {
  taskId: string;
  taskNumber: string;
  taskStatus: string;
  priority: number;
  rowVersion: number;
  stationCode: string | null;
  claimState: 'MINE' | 'AVAILABLE';
  claimExpiresAt: string | null;
  expectedItemCount: number;
  verifiedItemCount: number;
  blockingExceptionCount: number;
  carrierCutoffAt: string | null;
}
export interface PackShipQueueResponse {
  contractVersion: 'packship.queue.v1.1';
  scope: PackShipQueueScope;
  tasks: PackShipQueueItem[];
  nextCursor: string | null;
  generatedAt: string;
}
export function assertQueueResponse(x: unknown, scope: PackShipQueueScope, limit: number): PackShipQueueResponse {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('QUEUE_INVALID');
  const a = x as Partial<PackShipQueueResponse>;
  if (a.contractVersion !== 'packship.queue.v1.1' || a.scope !== scope || !Array.isArray(a.tasks)
    || a.tasks.length > limit || (a.nextCursor !== null && typeof a.nextCursor !== 'string')) {
    throw new Error('QUEUE_INVALID');
  }
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  if (a.nextCursor && (!/^[A-Za-z0-9+/=]{16,1024}\.[A-Za-z0-9_-]{43}$/.test(a.nextCursor) || a.nextCursor.length > 1120)) throw new Error('QUEUE_INVALID_CURSOR');
  for (const t of a.tasks) {
    if (!t || !uuid.test(t.taskId) || typeof t.taskNumber !== 'string' ||
        !Number.isSafeInteger(t.priority) || !Number.isSafeInteger(t.rowVersion) ||
        !['MINE','AVAILABLE'].includes(t.claimState) || typeof t.taskStatus !== 'string' || !t.taskStatus ||
        !Number.isSafeInteger(t.expectedItemCount) || t.expectedItemCount<0 ||
        !Number.isSafeInteger(t.verifiedItemCount) || t.verifiedItemCount<0 ||
        t.verifiedItemCount>t.expectedItemCount ||
        !Number.isSafeInteger(t.blockingExceptionCount) || t.blockingExceptionCount<0 ||
        (t.stationCode !== null && typeof t.stationCode !== 'string') ||
        (t.claimExpiresAt !== null && typeof t.claimExpiresAt !== 'string') ||
        (t.carrierCutoffAt !== null && (typeof t.carrierCutoffAt !== 'string' || !Number.isFinite(Date.parse(t.carrierCutoffAt)))) ||
        (t.claimExpiresAt !== null && (typeof t.claimExpiresAt !== 'string' || !Number.isFinite(Date.parse(t.claimExpiresAt))))) {
      throw new Error('QUEUE_INVALID_TASK');
    }
  }
  if (typeof a.generatedAt !== 'string' || !Number.isFinite(Date.parse(a.generatedAt))) throw new Error('QUEUE_INVALID_TIME');
  if (a.tasks.length === 0 && a.nextCursor !== null) throw new Error('QUEUE_INVALID_CURSOR');
  if (new Set(a.tasks.map(t=>t.taskId)).size !== a.tasks.length) throw new Error('QUEUE_DUPLICATE_TASK');
  return a as PackShipQueueResponse;
}
