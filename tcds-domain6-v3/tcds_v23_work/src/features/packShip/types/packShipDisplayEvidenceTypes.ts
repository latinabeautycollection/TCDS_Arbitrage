export interface PackShipDisplayEvidence {
  contractVersion: 'packship.display.v1.1';
  taskId: string;
  taskRowVersion: number;
  taskStatus: string;
  trackingNumber: string | null;
  measurement: {source:'MANUAL'|'SCALE'|'UNKNOWN'|'PENDING';stable:boolean;manualApprovalId:string|null};
}
