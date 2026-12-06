-- GreenDesk: privater Foto-Bucket. Hochgeladen wird nur mit der Service-Rolle.
-- Pfad: <company_id>/<inquiry_id>/<datei>.jpg; gelesen werden darf nur, wer zur Firma im ersten Pfadteil gehört.
INSERT INTO storage.buckets (id, name, public) VALUES ('inquiry-photos', 'inquiry-photos', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "inquiry_photos_member_read" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'inquiry-photos'
    AND EXISTS (
      SELECT 1 FROM public.company_members m
      WHERE m.user_id = auth.uid() AND m.company_id::text = (storage.foldername(name))[1]
    )
  );
