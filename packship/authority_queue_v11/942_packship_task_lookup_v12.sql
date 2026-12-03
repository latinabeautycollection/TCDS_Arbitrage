-- PS-Q04 optional exact task-number search; intentionally narrow (not fuzzy browsing).
-- Uses existing certified per-task reader AFTER facility/device/station authorization.
-- Migration number 942 is provisional until authoritative migration ledger checked.
BEGIN;
CREATE FUNCTION warehouse.packship_lookup_task_number_v12(
  p_auth_session_id uuid, p_task_number text
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $f$
DECLARE a warehouse.packship_actor_t; v_id uuid;
BEGIN
  a:=warehouse.packship__actor(p_auth_session_id);
  IF p_task_number IS NULL OR length(p_task_number)<3 OR length(p_task_number)>64
     OR p_task_number !~ '^PK-[A-Za-z0-9-]+$' THEN
    RAISE EXCEPTION 'PACKSHIP_LOOKUP_INVALID' USING ERRCODE='22023';
  END IF;
  SELECT t.packing_task_id INTO v_id
  FROM warehouse.packing_tasks t
  LEFT JOIN LATERAL (
    SELECT c.employee_id,c.device_id
    FROM warehouse.packing_task_claims c
    WHERE c.packing_task_id=t.packing_task_id AND c.released_at IS NULL
      AND c.expires_at>clock_timestamp()
    ORDER BY c.claimed_at DESC,c.packing_task_claim_id DESC LIMIT 1
  ) claim ON true
  WHERE t.facility_id=a.facility_id
    AND (t.assigned_station_id IS NULL OR t.assigned_station_id=a.device_station_id)
    AND t.task_number=p_task_number
    AND (claim.employee_id IS NULL OR
      (claim.employee_id=a.employee_id AND claim.device_id=a.device_id))
    AND t.status IN ('READY','CLAIMED','CONTENTS_VERIFYING','PACKING','MEASURING',
      'EVIDENCE_PENDING','PACKED','SHIPPING_REVIEW','LABEL_PENDING',
      'LABEL_PURCHASED','PRINTING','LABEL_VERIFIED')
  LIMIT 1;
  IF v_id IS NULL THEN RETURN jsonb_build_object('found',false); END IF;
  RETURN jsonb_build_object('found',true,'taskId',v_id);
END $f$;
REVOKE ALL ON FUNCTION warehouse.packship_lookup_task_number_v12(uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION warehouse.packship_lookup_task_number_v12(uuid,text) FROM anon,authenticated;
GRANT EXECUTE ON FUNCTION warehouse.packship_lookup_task_number_v12(uuid,text) TO tcds_packship_api;
COMMIT;
