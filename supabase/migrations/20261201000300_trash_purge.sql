-- GreenDesk: Papierkorb leeren. Anfragen, die länger als 30 Tage im Papierkorb liegen, werden endgültig gelöscht.
-- Aufgerufen vom Cron-Endpunkt (POST /api/cron/run) mit der Service-Rolle. Jede Löschung steht im Protokoll.
CREATE FUNCTION public.purge_expired_trash() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n int;
BEGIN
  WITH d AS (
    DELETE FROM public.inquiries
    WHERE deleted_at IS NOT NULL AND deleted_at < now() - interval '30 days'
    RETURNING company_id
  ), logged AS (
    INSERT INTO public.audit_log (company_id, action, target)
    SELECT company_id, 'trash_purged', count(*)::text || ' Anfragen' FROM d GROUP BY company_id
    RETURNING 1
  )
  SELECT count(*) INTO n FROM d;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_trash() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_trash() TO service_role;
