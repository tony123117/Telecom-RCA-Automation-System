
CREATE TABLE public.rca_export_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date date NOT NULL,
  state text,
  site_id text NOT NULL,
  cell_id text,
  network text,
  category text,
  bucket text,
  high_level text,
  details text,
  fme text,
  availability numeric,
  downtime numeric,
  source text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rca_export_history TO anon, authenticated;
GRANT ALL ON public.rca_export_history TO service_role;
ALTER TABLE public.rca_export_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read export history" ON public.rca_export_history FOR SELECT USING (true);
CREATE POLICY "Anyone can insert export history" ON public.rca_export_history FOR INSERT WITH CHECK (true);
CREATE INDEX rca_export_history_site_idx ON public.rca_export_history (site_id);
CREATE INDEX rca_export_history_date_idx ON public.rca_export_history (report_date DESC);

CREATE TABLE public.rca_learned_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  keyword text NOT NULL UNIQUE,
  category text NOT NULL,
  bucket text NOT NULL,
  count integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rca_learned_mappings TO anon, authenticated;
GRANT ALL ON public.rca_learned_mappings TO service_role;
ALTER TABLE public.rca_learned_mappings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read learned mappings" ON public.rca_learned_mappings FOR SELECT USING (true);
CREATE POLICY "Anyone can write learned mappings" ON public.rca_learned_mappings FOR ALL USING (true) WITH CHECK (true);

CREATE TABLE public.rca_fme_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id text NOT NULL UNIQUE,
  fme_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rca_fme_mappings TO anon, authenticated;
GRANT ALL ON public.rca_fme_mappings TO service_role;
ALTER TABLE public.rca_fme_mappings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read fme mappings" ON public.rca_fme_mappings FOR SELECT USING (true);
CREATE POLICY "Anyone can write fme mappings" ON public.rca_fme_mappings FOR ALL USING (true) WITH CHECK (true);

CREATE TABLE public.rca_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  keyword text NOT NULL UNIQUE,
  from_category text,
  from_bucket text,
  to_category text,
  to_bucket text,
  count integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rca_corrections TO anon, authenticated;
GRANT ALL ON public.rca_corrections TO service_role;
ALTER TABLE public.rca_corrections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read corrections" ON public.rca_corrections FOR SELECT USING (true);
CREATE POLICY "Anyone can write corrections" ON public.rca_corrections FOR ALL USING (true) WITH CHECK (true);
