-- Additive station-authenticated API reader; existing V0.2 writer and reader remain unchanged.
-- Requires explicit governance confirmation that detailed task visibility is station-restricted.
BEGIN;
CREATE FUNCTION warehouse.packship_get_task_station_v13(p_auth_session_id uuid,p_task_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp
AS $fn$
DECLARE a warehouse.packship_actor_t; t warehouse.packing_tasks%ROWTYPE;
BEGIN
 a:=warehouse.packship__actor(p_auth_session_id);
 SELECT * INTO t FROM warehouse.packing_tasks WHERE packing_task_id=p_task_id AND facility_id=a.facility_id;
 IF NOT FOUND THEN PERFORM warehouse.packship__fail('PACKSHIP_TASK_NOT_FOUND'); END IF;
 IF t.assigned_station_id IS NOT NULL AND t.assigned_station_id IS DISTINCT FROM a.device_station_id THEN
   PERFORM warehouse.packship__fail('PACKSHIP_STATION_MISMATCH'); END IF;
 RETURN warehouse.packship_get_task_v2(p_auth_session_id,p_task_id);
END $fn$;
REVOKE ALL ON FUNCTION warehouse.packship_get_task_station_v13(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION warehouse.packship_get_task_station_v13(uuid,uuid) TO tcds_packship_api;
CREATE FUNCTION warehouse.packship_list_packaging_options_station_v13(p_auth_session_id uuid,p_task_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp
AS $fn$
DECLARE a warehouse.packship_actor_t; t warehouse.packing_tasks%ROWTYPE;
BEGIN
 a:=warehouse.packship__actor(p_auth_session_id);
 SELECT * INTO t FROM warehouse.packing_tasks WHERE packing_task_id=p_task_id AND facility_id=a.facility_id;
 IF NOT FOUND THEN PERFORM warehouse.packship__fail('PACKSHIP_TASK_NOT_FOUND'); END IF;
 IF t.assigned_station_id IS NOT NULL AND t.assigned_station_id IS DISTINCT FROM a.device_station_id THEN
   PERFORM warehouse.packship__fail('PACKSHIP_STATION_MISMATCH'); END IF;
 RETURN warehouse.packship_list_packaging_options_v2(p_auth_session_id,p_task_id);
END $fn$;
REVOKE ALL ON FUNCTION warehouse.packship_list_packaging_options_station_v13(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION warehouse.packship_list_packaging_options_station_v13(uuid,uuid) TO tcds_packship_api;
COMMIT;
