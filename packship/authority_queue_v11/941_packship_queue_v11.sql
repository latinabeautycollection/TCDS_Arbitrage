-- TCDS PS-Q01 v1.1: additive read-only packing queue, no changes to existing writers.
-- PRECONDITIONS: verify installed migration ledger, roles, and approved PS-Q00 baseline.
BEGIN;
CREATE FUNCTION warehouse.packship_list_tasks_v11(
  p_auth_session_id uuid,
  p_scope text DEFAULT 'available',
  p_limit integer DEFAULT 25,
  p_cursor text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  a warehouse.packship_actor_t;
  v_now timestamptz := clock_timestamp();
  v_cursor jsonb;
  v_priority smallint;
  v_opened_at timestamptz;
  v_task_id uuid;
  v_rows jsonb;
  v_last record;
  v_has_more boolean;
  v_result_cursor text;
BEGIN
  -- Existing certified authority resolves active session, employee, device, facility, role, station.
  a := warehouse.packship__actor(p_auth_session_id);
  IF p_scope IS NULL OR p_scope NOT IN ('mine','available') OR p_limit IS NULL
     OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'PACKSHIP_QUEUE_PARAMETERS_INVALID' USING ERRCODE='22023';
  END IF;
  IF p_cursor IS NOT NULL THEN
    IF length(p_cursor)>1024 OR p_cursor !~ '^[A-Za-z0-9+/=]+$' THEN
      RAISE EXCEPTION 'PACKSHIP_QUEUE_CURSOR_INVALID' USING ERRCODE='22023';
    END IF;
    BEGIN
      v_cursor := convert_from(decode(p_cursor,'base64'),'UTF8')::jsonb;
      IF jsonb_typeof(v_cursor) IS DISTINCT FROM 'object'
        OR v_cursor->>'v' IS DISTINCT FROM '1'
        OR v_cursor->>'scope' IS DISTINCT FROM p_scope
        OR v_cursor->>'sessionHash' IS DISTINCT FROM encode(sha256(convert_to(p_auth_session_id::text,'UTF8')),'hex')
        OR v_cursor->>'facility' IS DISTINCT FROM a.facility_id::text
        OR v_cursor->>'device' IS DISTINCT FROM a.device_id::text
        OR (v_cursor->>'issuedAt') IS NULL
        OR (v_cursor->>'issuedAt')::timestamptz < v_now - interval '10 minutes'
        OR (v_cursor->>'issuedAt')::timestamptz > v_now + interval '1 minute' THEN
        RAISE EXCEPTION 'BAD';
      END IF;
      v_priority := (v_cursor->>'priority')::smallint;
      v_opened_at := (v_cursor->>'openedAt')::timestamptz;
      v_task_id := (v_cursor->>'taskId')::uuid;
      IF v_priority IS NULL OR v_opened_at IS NULL OR v_task_id IS NULL THEN
        RAISE EXCEPTION 'BAD';
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'PACKSHIP_QUEUE_CURSOR_INVALID' USING ERRCODE='22023';
    END;
  END IF;

  -- Nonterminal statuses mirror packship_claim_task_v2. Station rule mirrors packship__lock_task.
  -- Expired claims are available for authoritative takeover; selecting never claims a task.
  WITH eligible AS (
    SELECT t.packing_task_id,t.task_number,t.status,t.priority,t.opened_at,
      t.row_version,t.carrier_cutoff_at,s.station_code::text AS station_code,
      coalesce(items.expected_item_count,0) AS expected_item_count,
      coalesce(items.verified_item_count,0) AS verified_item_count,
      coalesce(exceptions.blocking_exception_count,0) AS blocking_exception_count,
      c.expires_at AS claim_expires_at,
      CASE WHEN c.employee_id=a.employee_id AND c.device_id=a.device_id
           THEN 'MINE' ELSE 'AVAILABLE' END AS claim_state
    FROM warehouse.packing_tasks t
    LEFT JOIN warehouse.stations s ON s.station_id=t.assigned_station_id
      AND s.facility_id=t.facility_id
    LEFT JOIN LATERAL (
      SELECT count(*) AS expected_item_count,
             count(*) FILTER (WHERE i.status IN ('VERIFIED','PACKED')) AS verified_item_count
      FROM warehouse.packing_task_items i
      WHERE i.packing_task_id=t.packing_task_id
    ) items ON true
    LEFT JOIN LATERAL (
      SELECT count(*) AS blocking_exception_count
      FROM warehouse.packing_exceptions e
      WHERE e.packing_task_id=t.packing_task_id AND e.blocking IS TRUE
        AND e.status NOT IN ('RESOLVED','REJECTED','VOIDED')
    ) exceptions ON true
    LEFT JOIN LATERAL (
      SELECT x.employee_id,x.device_id,x.expires_at
      FROM warehouse.packing_task_claims x
      WHERE x.packing_task_id=t.packing_task_id AND x.released_at IS NULL
        AND x.expires_at>v_now
      ORDER BY x.claimed_at DESC,x.packing_task_claim_id DESC LIMIT 1
    ) c ON true
    WHERE t.facility_id=a.facility_id
      AND (t.assigned_station_id IS NULL OR t.assigned_station_id=a.device_station_id)
      AND t.status IN ('READY','CLAIMED','CONTENTS_VERIFYING','PACKING','MEASURING',
        'EVIDENCE_PENDING','PACKED','SHIPPING_REVIEW','LABEL_PENDING',
        'LABEL_PURCHASED','PRINTING','LABEL_VERIFIED')
      AND ((p_scope='mine' AND c.employee_id=a.employee_id AND c.device_id=a.device_id)
        OR (p_scope='available' AND c.employee_id IS NULL))
      AND (p_cursor IS NULL OR t.priority<v_priority
        OR (t.priority=v_priority AND t.opened_at>v_opened_at)
        OR (t.priority=v_priority AND t.opened_at=v_opened_at
          AND t.packing_task_id>v_task_id))
  ), limited AS (
    SELECT * FROM eligible ORDER BY priority DESC,opened_at ASC,packing_task_id ASC
      LIMIT p_limit+1
  ), numbered AS (
    SELECT limited.*,row_number() OVER (
      ORDER BY priority DESC,opened_at ASC,packing_task_id ASC) rn FROM limited
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'taskId',packing_task_id,'taskNumber',task_number,'taskStatus',status,
    'priority',priority,'rowVersion',row_version,'stationCode',station_code,
    'claimState',claim_state,'claimExpiresAt',claim_expires_at,
    'expectedItemCount',expected_item_count,'verifiedItemCount',verified_item_count,
    'blockingExceptionCount',blocking_exception_count,
    'carrierCutoffAt',carrier_cutoff_at) ORDER BY rn)
    FILTER (WHERE rn<=p_limit),'[]'::jsonb),
    coalesce(bool_or(rn>p_limit),false)
  INTO v_rows,v_has_more FROM numbered;

  IF v_has_more THEN
    -- Recover the last *returned* item, not the extra has-more row. The cursor
    -- encodes stable ordering columns independently of subsequent claim changes.
    SELECT t.priority,t.opened_at,t.packing_task_id INTO v_last
    FROM warehouse.packing_tasks t
    WHERE t.packing_task_id = (v_rows->(jsonb_array_length(v_rows)-1)->>'taskId')::uuid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PACKSHIP_QUEUE_CURSOR_STALE' USING ERRCODE='22023';
    END IF;
    -- TCDS F1: Postgres base64 wraps every 76 characters; the cursor must be a single line.
    v_result_cursor := translate(encode(convert_to(jsonb_build_object(
      'v',1,'scope',p_scope,'sessionHash',encode(sha256(convert_to(p_auth_session_id::text,'UTF8')),'hex'),
      'facility',a.facility_id,'device',a.device_id,
      'priority',v_last.priority,'openedAt',v_last.opened_at,'taskId',v_last.packing_task_id,
      'issuedAt',v_now
    )::text,'UTF8'),'base64'),E'\n\r','');
  END IF;
  RETURN jsonb_build_object('contractVersion','packship.queue.v1.1',
    'scope',p_scope,'tasks',v_rows,'nextCursor',v_result_cursor,'generatedAt',v_now);
END $fn$;
REVOKE ALL ON FUNCTION warehouse.packship_list_tasks_v11(uuid,text,integer,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION warehouse.packship_list_tasks_v11(uuid,text,integer,text) FROM anon,authenticated;
GRANT EXECUTE ON FUNCTION warehouse.packship_list_tasks_v11(uuid,text,integer,text) TO tcds_packship_api;

-- Additive, read-only display evidence: avoids rewriting certified packship__snapshot.
CREATE FUNCTION warehouse.packship_get_display_evidence_v11(
  p_auth_session_id uuid,p_task_id uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $display$
DECLARE
  a warehouse.packship_actor_t;
  t warehouse.packing_tasks%ROWTYPE;
  p warehouse.packages%ROWTYPE;
  v_tracking text;
  v_type text;
  v_stable boolean;
  v_approval uuid;
  v_scale_measurement bigint;
  v_weigh_session uuid;
BEGIN
  a := warehouse.packship__actor(p_auth_session_id);
  SELECT * INTO t FROM warehouse.packing_tasks WHERE packing_task_id=p_task_id
    AND facility_id=a.facility_id;
  IF NOT FOUND THEN PERFORM warehouse.packship__fail('PACKSHIP_TASK_NOT_FOUND'); END IF;
  IF t.assigned_station_id IS NOT NULL AND t.assigned_station_id IS DISTINCT FROM a.device_station_id THEN
    PERFORM warehouse.packship__fail('PACKSHIP_STATION_MISMATCH');
  END IF;
  p := warehouse.packship__current_package(p_task_id);
  IF p.package_id IS NOT NULL THEN
    SELECT h.tracking_number::text INTO v_tracking
      FROM warehouse.shipping_handoffs h
     WHERE h.package_id=p.package_id
     ORDER BY h.created_at DESC LIMIT 1;
    v_type := upper(coalesce(p.metadata->'weightSource'->>'type',''));
    IF v_type NOT IN ('MANUAL','SCALE') THEN v_type:='UNKNOWN'; END IF;
    v_stable := false;
    IF v_type='SCALE' THEN
      BEGIN
        v_scale_measurement := (p.metadata->'weightSource'->>'scaleMeasurementId')::bigint; -- TCDS F2: bigint id
        v_weigh_session := (p.metadata->'weightSource'->>'weighSessionId')::uuid;
      EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        v_scale_measurement := NULL; v_weigh_session := NULL;
      END;
      IF v_scale_measurement IS NOT NULL AND v_weigh_session IS NOT NULL THEN
        SELECT EXISTS (
          SELECT 1 FROM warehouse_control.weigh_sessions ws
          JOIN warehouse_telemetry.scale_measurements sm
            ON sm.weigh_session_id=ws.weigh_session_id
             AND sm.scale_measurement_id=ws.accepted_measurement_id
          WHERE ws.weigh_session_id=v_weigh_session AND ws.package_id=p.package_id
            AND ws.facility_id=a.facility_id AND ws.voided_at IS NULL
            AND sm.scale_measurement_id=v_scale_measurement AND sm.stable IS TRUE
            AND sm.accepted_at IS NOT NULL AND NOT sm.overload AND NOT sm.underload
        ) INTO v_stable;
      END IF;
    END IF;
    IF v_type='MANUAL' AND p.metadata->'weightSource'->>'overrideDecisionId' IS NOT NULL THEN
      v_approval := (p.metadata->'weightSource'->>'overrideDecisionId')::uuid;
    END IF;
  ELSE
    v_type:='PENDING'; v_stable:=false;
  END IF;
  RETURN jsonb_build_object('contractVersion','packship.display.v1.1',
    'taskId',t.packing_task_id,'taskRowVersion',t.row_version,
    'measurement',jsonb_build_object('source',v_type,'stable',v_stable,
                                    'manualApprovalId',v_approval),
    'trackingNumber',v_tracking,'taskStatus',t.status);
END $display$;
REVOKE ALL ON FUNCTION warehouse.packship_get_display_evidence_v11(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION warehouse.packship_get_display_evidence_v11(uuid,uuid) FROM anon,authenticated;
GRANT EXECUTE ON FUNCTION warehouse.packship_get_display_evidence_v11(uuid,uuid) TO tcds_packship_api;
COMMIT;
