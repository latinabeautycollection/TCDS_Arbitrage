-- TCDS Pack/Ship Queue V1 — additive read-only authority.
-- Apply only after PS-Q00 deployment baseline and migration-ledger review.
-- Queue visibility is facility/session/device bounded; only existing Pack/Ship writers mutate tasks.
BEGIN;
CREATE OR REPLACE FUNCTION warehouse.packship_list_tasks_v1(
  p_auth_session_id uuid,
  p_scope text DEFAULT 'available',
  p_limit integer DEFAULT 25,
  p_after_task_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $function$
DECLARE
  a warehouse.packship_actor_t;
  v_anchor warehouse.packing_tasks%ROWTYPE;
  v_rows jsonb;
  v_next uuid;
  v_size integer;
  v_now timestamptz := clock_timestamp();
BEGIN
  a := warehouse.packship__actor(p_auth_session_id);
  IF p_scope IS NULL OR p_scope NOT IN ('mine','available') THEN
    RAISE EXCEPTION 'PACKSHIP_QUEUE_SCOPE_INVALID' USING ERRCODE='22023';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 50 THEN
    RAISE EXCEPTION 'PACKSHIP_QUEUE_LIMIT_INVALID' USING ERRCODE='22023';
  END IF;
  IF p_after_task_id IS NOT NULL THEN
    SELECT * INTO v_anchor FROM warehouse.packing_tasks
     WHERE packing_task_id=p_after_task_id AND facility_id=a.facility_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PACKSHIP_QUEUE_CURSOR_INVALID' USING ERRCODE='22023';
    END IF;
  END IF;
  WITH visible AS (
    SELECT t.packing_task_id, t.task_number, t.status, t.priority, t.opened_at,
           t.row_version, t.carrier_cutoff_at,
           s.station_code::text AS station_code,
           c.expires_at AS claim_expires_at,
           CASE WHEN c.employee_id=a.employee_id AND c.device_id=a.device_id
                THEN 'MINE' WHEN c.packing_task_claim_id IS NULL THEN 'AVAILABLE'
                ELSE 'HELD_BY_OTHER' END AS claim_state
      FROM warehouse.packing_tasks t
      LEFT JOIN warehouse.stations s ON s.station_id=t.assigned_station_id
        AND s.facility_id=t.facility_id
      LEFT JOIN LATERAL (
        SELECT pc.packing_task_claim_id,pc.employee_id,pc.device_id,pc.expires_at
          FROM warehouse.packing_task_claims pc
         WHERE pc.packing_task_id=t.packing_task_id AND pc.released_at IS NULL
           AND pc.expires_at > v_now
         ORDER BY pc.claimed_at DESC,pc.packing_task_claim_id DESC LIMIT 1
      ) c ON true
     WHERE t.facility_id=a.facility_id
       AND t.status IN ('READY','CLAIMED','CONTENTS_VERIFYING','PACKING','MEASURING',
                        'EVIDENCE_PENDING','PACKED','SHIPPING_REVIEW','LABEL_PENDING',
                        'LABEL_PURCHASED','PRINTING','LABEL_VERIFIED')
       AND ((p_scope='mine' AND c.employee_id=a.employee_id AND c.device_id=a.device_id)
         OR (p_scope='available' AND c.packing_task_claim_id IS NULL))
       AND (p_after_task_id IS NULL OR
            t.priority < v_anchor.priority OR
            (t.priority=v_anchor.priority AND t.opened_at > v_anchor.opened_at) OR
            (t.priority=v_anchor.priority AND t.opened_at=v_anchor.opened_at
              AND t.packing_task_id > v_anchor.packing_task_id))
  ), page AS (
    SELECT * FROM visible ORDER BY priority DESC, opened_at ASC, packing_task_id ASC LIMIT p_limit+1
  ), numbered AS (
    SELECT page.*, row_number() OVER (ORDER BY priority DESC, opened_at ASC, packing_task_id ASC) rn FROM page
  )
  SELECT coalesce(jsonb_agg(
    jsonb_build_object('taskId',packing_task_id,'taskNumber',task_number,
                       'taskStatus',status,'priority',priority,'rowVersion',row_version,
                       'stationCode',station_code,'claimState',claim_state,
                       'claimExpiresAt',claim_expires_at,'carrierCutoffAt',carrier_cutoff_at)
    ORDER BY rn) FILTER (WHERE rn<=p_limit),'[]'::jsonb),
    (SELECT packing_task_id FROM numbered WHERE rn=p_limit)
    INTO v_rows, v_next
    FROM numbered;
  SELECT jsonb_array_length(v_rows) INTO v_size;
  IF v_size<p_limit OR NOT EXISTS (
      SELECT 1 FROM warehouse.packing_tasks t
       WHERE t.packing_task_id=v_next
    ) THEN
    v_next := NULL;
  ELSE
    -- Only issue the continuation cursor if at least one more eligible row exists.
    -- Page reads are snapshots; clients must refresh after mutations.
    WITH visible AS (
      SELECT t.packing_task_id FROM warehouse.packing_tasks t
        LEFT JOIN LATERAL (
          SELECT pc.employee_id,pc.device_id,pc.packing_task_claim_id
          FROM warehouse.packing_task_claims pc WHERE pc.packing_task_id=t.packing_task_id
            AND pc.released_at IS NULL AND pc.expires_at>v_now
          ORDER BY pc.claimed_at DESC,pc.packing_task_claim_id DESC LIMIT 1
        ) c ON true
      WHERE t.facility_id=a.facility_id
        AND t.status IN ('READY','CLAIMED','CONTENTS_VERIFYING','PACKING','MEASURING',
                         'EVIDENCE_PENDING','PACKED','SHIPPING_REVIEW','LABEL_PENDING',
                         'LABEL_PURCHASED','PRINTING','LABEL_VERIFIED')
        AND ((p_scope='mine' AND c.employee_id=a.employee_id AND c.device_id=a.device_id)
           OR (p_scope='available' AND c.packing_task_claim_id IS NULL))
        AND (t.priority < (SELECT priority FROM warehouse.packing_tasks WHERE packing_task_id=v_next)
           OR (t.priority=(SELECT priority FROM warehouse.packing_tasks WHERE packing_task_id=v_next)
               AND t.opened_at>(SELECT opened_at FROM warehouse.packing_tasks WHERE packing_task_id=v_next))
           OR (t.priority=(SELECT priority FROM warehouse.packing_tasks WHERE packing_task_id=v_next)
               AND t.opened_at=(SELECT opened_at FROM warehouse.packing_tasks WHERE packing_task_id=v_next)
               AND t.packing_task_id>v_next))
    )
    SELECT CASE WHEN EXISTS(SELECT 1 FROM visible) THEN v_next ELSE NULL::uuid END INTO v_next;
  END IF;
  RETURN jsonb_build_object('contractVersion','packship.queue.v1','scope',p_scope,
                            'tasks',v_rows,'nextCursor',v_next,'generatedAt',v_now);
END $function$;
REVOKE ALL ON FUNCTION warehouse.packship_list_tasks_v1(uuid,text,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION warehouse.packship_list_tasks_v1(uuid,text,integer,uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION warehouse.packship_list_tasks_v1(uuid,text,integer,uuid) TO tcds_packship_api;
COMMIT;
