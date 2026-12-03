-- Apply only after API and PWA have been rolled back, and no code refers to the reader.
BEGIN;
REVOKE ALL ON FUNCTION warehouse.packship_list_tasks_v11(uuid,text,integer,text) FROM tcds_packship_api;
DROP FUNCTION IF EXISTS warehouse.packship_get_display_evidence_v11(uuid,uuid);
DROP FUNCTION IF EXISTS warehouse.packship_list_tasks_v11(uuid,text,integer,text);
COMMIT;
