/** Read-only Pack/Ship queue. The API/database decide visibility and claim eligibility. */
export type PackShipQueueScope = 'mine' | 'available';
export interface PackShipQueueTask {
  taskId: string;
  taskNumber: string;
  taskStatus: string;
  priority: number;
  rowVersion: number;
  stationCode: string | null;
  claimState: 'MINE' | 'AVAILABLE';
  claimExpiresAt: string | null;
  carrierCutoffAt: string | null;
}
export interface PackShipQueueResponse {
  contractVersion: 'packship.queue.v1';
  scope: PackShipQueueScope;
  tasks: PackShipQueueTask[];
  nextCursor: string | null;
  generatedAt: string;
}
