-- Only after rolling back API/PWA to original reader.
BEGIN;
REVOKE ALL ON FUNCTION warehouse.packship_get_task_station_v13(uuid,uuid) FROM tcds_packship_api;
DROP FUNCTION IF EXISTS warehouse.packship_get_task_station_v13(uuid,uuid);
REVOKE ALL ON FUNCTION warehouse.packship_list_packaging_options_station_v13(uuid,uuid) FROM tcds_packship_api;
DROP FUNCTION IF EXISTS warehouse.packship_list_packaging_options_station_v13(uuid,uuid);
COMMIT;
