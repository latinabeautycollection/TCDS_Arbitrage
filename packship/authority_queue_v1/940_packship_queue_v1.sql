-- PS-Q01: Read-only, session/device/facility-authorized Pack/Ship queue.
-- Release only after baseline/migration-ledger review; no task writers are changed.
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
  v_now timestamptz := clock_timestamp();
  v_anchor_priority smallint;
  v_anchor_opened_at timestamptz;
  v_anchor_id uuid;
  v_rows jsonb;
  v_cursor uuid;
  v_has_more boolean;
BEGIN
  a := warehouse.packship__actor(p_auth_session_id);
  IF p_scope IS NULL OR p_scope NOT IN ('mine','available') THEN
    RAISE EXCEPTION 'PACKSHIP_QUEUE_SCOPE_INVALID' USING ERRCODE='22023';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 50 THEN
    RAISE EXCEPTION 'PACKSHIP_QUEUE_LIMIT_INVALID' USING ERRCODE='22023';
  END IF;
  -- The continuation anchor must remain visible to this exact session scope.
  IF p_after_task_id IS NOT NULL THEN
    SELECT t.priority, t.opened_at, t.packing_task_id
      INTO v_anchor_priority, v_anchor_opened_at, v_anchor_id
    FROM warehouse.packing_tasks t
    LEFT JOIN LATERAL (
      SELECT c.employee_id, c.device_id, c.packing_task_claim_id
      FROM warehouse.packing_task_claims c
      WHERE c.packing_task_id=t.packing_task_id AND c.released_at IS NULL
        AND c.expires_at>v_now
      ORDER BY c.claimed_at DESC, c.packing_task_claim_id DESC LIMIT 1
    ) c ON true
    WHERE t.packing_task_id=p_after_task_id AND t.facility_id=a.facility_id
      AND t.status IN ('READY','CLAIMED','CONTENTS_VERIFYING','PACKING','MEASURING',
        'EVIDENCE_PENDING','PACKED','SHIPPING_REVIEW','LABEL_PENDING',
        'LABEL_PURCHASED','PRINTING','LABEL_VERIFIED')
      AND ((p_scope='mine' AND c.employee_id=a.employee_id AND c.device_id=a.device_id)
        OR (p_scope='available' AND c.packing_task_claim_id IS NULL));
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PACKSHIP_QUEUE_CURSOR_INVALID' USING ERRCODE='22023';
    END IF;
  END IF;

  WITH visible AS (
    SELECT t.packing_task_id, t.task_number, t.status, t.priority,
           t.opened_at, t.row_version, t.carrier_cutoff_at,
           s.station_code::text station_code,
           c.expires_at claim_expires_at,
           CASE WHEN c.employee_id=a.employee_id AND c.device_id=a.device_id
                  THEN 'MINE' ELSE 'AVAILABLE' END claim_state
    FROM warehouse.packing_tasks t
    LEFT JOIN warehouse.stations s ON s.station_id=t.assigned_station_id
      AND s.facility_id=t.facility_id
    LEFT JOIN LATERAL (
      SELECT pc.packing_task_claim_id,pc.employee_id,pc.device_id,pc.expires_at
      FROM warehouse.packing_task_claims pc
      WHERE pc.packing_task_id=t.packing_task_id AND pc.released_at IS NULL
        AND pc.expires_at>v_now
      ORDER BY pc.claimed_at DESC,pc.packing_task_claim_id DESC LIMIT 1
    ) c ON true
    WHERE t.facility_id=a.facility_id
      AND t.status IN ('READY','CLAIMED','CONTENTS_VERIFYING','PACKING','MEASURING',
        'EVIDENCE_PENDING','PACKED','SHIPPING_REVIEW','LABEL_PENDING',
        'LABEL_PURCHASED','PRINTING','LABEL_VERIFIED')
      AND ((p_scope='mine' AND c.employee_id=a.employee_id AND c.device_id=a.device_id)
        OR (p_scope='available' AND c.packing_task_claim_id IS NULL))
      -- Reverse priority ordering, then ascending date and ID.
      AND (p_after_task_id IS NULL OR t.priority<v_anchor_priority
        OR (t.priority=v_anchor_priority AND t.opened_at>v_anchor_opened_at)
        OR (t.priority=v_anchor_priority AND t.opened_at=v_anchor_opened_at
          AND t.packing_task_id>v_anchor_id))
  ), numbered AS (
    SELECT *, row_number() OVER (
      ORDER BY priority DESC, opened_at ASC, packing_task_id ASC
    ) rn
    FROM (SELECT * FROM visible ORDER BY priority DESC, opened_at ASC, packing_task_id ASC
          LIMIT (p_limit+1)) page
  )
  SELECT coalesce(jsonb_agg(
    jsonb_build_object('taskId',packing_task_id,'taskNumber',task_number,
       'taskStatus',status,'priority',priority,'rowVersion',row_version,
       'stationCode',station_code,'claimState',claim_state,
       'claimExpiresAt',claim_expires_at,'carrierCutoffAt',carrier_cutoff_at)
    ORDER BY rn) FILTER (WHERE rn<=p_limit),'[]'::jsonb),
    (SELECT packing_task_id FROM numbered WHERE rn=p_limit),
    coalesce(bool_or(rn>p_limit),false)
  INTO v_rows,v_cursor,v_has_more FROM numbered;

  RETURN jsonb_build_object('contractVersion','packship.queue.v1',
    'scope',p_scope,'tasks',v_rows,
    'nextCursor',CASE WHEN v_has_more THEN v_cursor ELSE NULL::uuid END,
    'generatedAt',v_now);
END $function$;
REVOKE ALL ON FUNCTION warehouse.packship_list_tasks_v1(uuid,text,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION warehouse.packship_list_tasks_v1(uuid,text,integer,uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION warehouse.packship_list_tasks_v1(uuid,text,integer,uuid) TO tcds_packship_api;
COMMIT;
