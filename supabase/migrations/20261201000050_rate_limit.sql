-- Rate-Limiting für das öffentliche Anfrage-Formular (aus dem Original übernommen)
CREATE TABLE IF NOT EXISTS public.rate_limit_hits (
  id BIGSERIAL PRIMARY KEY,
  bucket TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rate_limit_hits_bucket ON public.rate_limit_hits (bucket, created_at DESC);

ALTER TABLE public.rate_limit_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rate_limit_hits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.rate_limit_hits TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.rate_limit_hits_id_seq TO service_role;

-- Liefert true, wenn die Aktion erlaubt ist (und zählt sie dann mit), false bei Überschreitung.
CREATE OR REPLACE FUNCTION public.check_rate_limit(_bucket TEXT, _max INT, _window_seconds INT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_count INT;
BEGIN
  IF _bucket IS NULL OR length(_bucket) = 0 OR length(_bucket) > 200 THEN
    RAISE EXCEPTION 'Ungültiger Rate-Limit-Schlüssel';
  END IF;

  -- Pro Bucket serialisieren, damit parallele Anfragen das Limit nicht umgehen.
  PERFORM pg_advisory_xact_lock(hashtext(_bucket));

  -- Gelegentlich aufräumen.
  IF random() < 0.01 THEN
    DELETE FROM public.rate_limit_hits WHERE created_at < now() - interval '2 days';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.rate_limit_hits
  WHERE bucket = _bucket
    AND created_at > now() - make_interval(secs => _window_seconds);

  IF v_count >= _max THEN
    RETURN false;
  END IF;

  INSERT INTO public.rate_limit_hits (bucket) VALUES (_bucket);
  RETURN true;
END;
$fn$;

REVOKE ALL ON FUNCTION public.check_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(TEXT, INT, INT) TO service_role;
