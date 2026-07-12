
CREATE TABLE public.site_history (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  site_id TEXT NOT NULL,
  network TEXT,
  category TEXT NOT NULL,
  bucket TEXT NOT NULL,
  details TEXT,
  fme TEXT,
  report_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX site_history_site_id_idx ON public.site_history (site_id, report_date DESC);

GRANT SELECT, INSERT ON public.site_history TO anon, authenticated;
GRANT ALL ON public.site_history TO service_role;

ALTER TABLE public.site_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read site history"
  ON public.site_history FOR SELECT
  USING (true);

CREATE POLICY "Anyone can insert site history"
  ON public.site_history FOR INSERT
  WITH CHECK (true);
