import type { Pool } from "pg";
import type {
  CaptureEvidence,
  OperationHeaders,
  V02Result,
  V022PackagingOptionsResult,
} from "../contracts/packShipRouteTypes";

export class PackShipV02Repository {
  constructor(private readonly pool: Pool) {}

  async listTasks(authSessionId:string,scope:'mine'|'available',limit:number,cursor:string|null):Promise<unknown> {
    const result=await this.pool.query<{result:unknown}>(
      'select warehouse.packship_list_tasks_v11($1::uuid,$2::text,$3::integer,$4::text) result',
      [authSessionId,scope,limit,cursor]);
    if(!result.rows[0]?.result)throw new Error('PACKSHIP_QUEUE_RESULT_INVALID');
    return result.rows[0].result;
  }

  async lookupTaskNumber(authSessionId:string,taskNumber:string):Promise<unknown> {
    const result=await this.pool.query<{result:unknown}>(
      'select warehouse.packship_lookup_task_number_v12($1::uuid,$2::text) result',
      [authSessionId,taskNumber]);
    if(!result.rows[0]?.result)throw new Error('PACKSHIP_LOOKUP_RESULT_INVALID');
    return result.rows[0].result;
  }

  async getDisplayEvidence(authSessionId:string,taskId:string):Promise<unknown> {
    const result=await this.pool.query<{result:unknown}>(
      'select warehouse.packship_get_display_evidence_v11($1::uuid,$2::uuid) result',
      [authSessionId,taskId]);
    if(!result.rows[0]?.result)throw new Error('PACKSHIP_DISPLAY_RESULT_INVALID');
    return result.rows[0].result;
  }

  async getTask(authSessionId: string, taskId: string): Promise<V02Result> {
    return this.call(
      `select warehouse.packship_get_task_station_v13($1::uuid,$2::uuid) result`,
      [authSessionId, taskId],
    );
  }

  async listPackagingOptions(authSessionId: string, taskId: string): Promise<V022PackagingOptionsResult> {
    return this.call(
      `select warehouse.packship_list_packaging_options_station_v13($1::uuid,$2::uuid) result`,
      [authSessionId, taskId],
    ) as Promise<V022PackagingOptionsResult>;
  }

  async claim(authSessionId: string, taskId: string, op: OperationHeaders): Promise<V02Result> {
    return this.call(
      `select warehouse.packship_claim_task_v2($1::uuid,$2::uuid,$3,$4::uuid,$5::uuid) result`,
      [authSessionId, taskId, op.idempotencyKey, op.requestId, op.correlationId],
    );
  }

  async verifySource(input: {
    authSessionId: string;
    taskId: string;
    rowVersion: number;
    barcode: string;
    capture: CaptureEvidence;
    op: OperationHeaders;
  }): Promise<V02Result> {
    return this.call(
      `select warehouse.packship_verify_source_v2(
         $1::uuid,$2::uuid,$3::bigint,$4,$5::jsonb,$6,$7::uuid,$8::uuid
       ) result`,
      [input.authSessionId,input.taskId,input.rowVersion,input.barcode,
       JSON.stringify(input.capture),input.op.idempotencyKey,input.op.requestId,input.op.correlationId],
    );
  }

  async verifyItem(input: {
    authSessionId: string;
    taskId: string;
    rowVersion: number;
    barcode: string;
    capture: CaptureEvidence;
    op: OperationHeaders;
  }): Promise<V02Result> {
    return this.call(
      `select warehouse.packship_verify_item_v2(
         $1::uuid,$2::uuid,$3::bigint,$4,$5::jsonb,$6,$7::uuid,$8::uuid
       ) result`,
      [input.authSessionId,input.taskId,input.rowVersion,input.barcode,
       JSON.stringify(input.capture),input.op.idempotencyKey,input.op.requestId,input.op.correlationId],
    );
  }

  async selectPackage(input: {
    authSessionId: string; taskId: string; rowVersion: number;
    profileId: string; reason?: string; op: OperationHeaders;
  }): Promise<V02Result> {
    return this.call(
      `select warehouse.packship_select_package_v2(
        $1::uuid,$2::uuid,$3::bigint,$4::uuid,$5,$6,$7::uuid,$8::uuid
      ) result`,
      [input.authSessionId,input.taskId,input.rowVersion,input.profileId,input.reason ?? null,
       input.op.idempotencyKey,input.op.requestId,input.op.correlationId],
    );
  }

  async recordMeasurements(input: {
    authSessionId: string; taskId: string; taskRowVersion: number;
    packageId: string; packageRowVersion: number;
    weightOz: number; lengthIn: number; widthIn: number; heightIn: number;
    weightSource: unknown; op: OperationHeaders;
  }): Promise<V02Result> {
    return this.call(
      `select warehouse.packship_record_measurements_v2(
        $1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::bigint,
        $6::numeric,$7::numeric,$8::numeric,$9::numeric,$10::jsonb,$11,$12::uuid,$13::uuid
      ) result`,
      [input.authSessionId,input.taskId,input.taskRowVersion,input.packageId,input.packageRowVersion,
       input.weightOz,input.lengthIn,input.widthIn,input.heightIn,JSON.stringify(input.weightSource),
       input.op.idempotencyKey,input.op.requestId,input.op.correlationId],
    );
  }

  async complete(input: {
    authSessionId: string; taskId: string; taskRowVersion: number;
    packageId: string; packageRowVersion: number; op: OperationHeaders;
  }): Promise<V02Result> {
    return this.call(
      `select warehouse.packship_complete_task_v2(
        $1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::bigint,$6,$7::uuid,$8::uuid
      ) result`,
      [input.authSessionId,input.taskId,input.taskRowVersion,input.packageId,input.packageRowVersion,
       input.op.idempotencyKey,input.op.requestId,input.op.correlationId],
    );
  }

  async verifyLabel(input: {
    authSessionId: string; shipmentId: string; trackingBarcode: string; packageBarcode: string;
    physicalEvidence?: unknown; capture: CaptureEvidence; op: OperationHeaders;
  }): Promise<V02Result> {
    return this.call(
      `select warehouse.packship_verify_label_pair_v2(
        $1::uuid,$2::uuid,$3,$4,$5::jsonb,$6::jsonb,$7,$8::uuid,$9::uuid
      ) result`,
      [input.authSessionId,input.shipmentId,input.trackingBarcode,input.packageBarcode,
       // No physical evidence (typed pair) must be SQL NULL. JSON.stringify(null) is the jsonb value null, which the
       // database sees as present evidence and refuses (PACKSHIP_INPUT_INVALID physicalEvidence) -> 422.
       input.physicalEvidence == null ? null : JSON.stringify(input.physicalEvidence),JSON.stringify(input.capture),
       input.op.idempotencyKey,input.op.requestId,input.op.correlationId],
    );
  }

  async stageOutbound(input: {
    authSessionId: string; shipmentId: string; locationBarcode: string;
    capture: CaptureEvidence; op: OperationHeaders;
  }): Promise<V02Result> {
    return this.call(
      `select warehouse.packship_stage_outbound_v2(
        $1::uuid,$2::uuid,$3,$4::jsonb,$5,$6::uuid,$7::uuid
      ) result`,
      [input.authSessionId,input.shipmentId,input.locationBarcode,JSON.stringify(input.capture),
       input.op.idempotencyKey,input.op.requestId,input.op.correlationId],
    );
  }

  private async call(sql: string, values: unknown[]): Promise<V02Result> {
    const result = await this.pool.query<{ result: V02Result }>(sql, values);
    const value = result.rows[0]?.result;
    if (!value || typeof value !== "object") throw new Error("PACKSHIP_V02_RESULT_INVALID");
    return value;
  }
}
