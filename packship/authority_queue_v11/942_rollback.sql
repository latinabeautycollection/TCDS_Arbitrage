-- Run only after reverting PWA/API; do not modify existing writers.
BEGIN;
DROP FUNCTION IF EXISTS warehouse.packship_lookup_task_number_v12(uuid,text);
COMMIT;
