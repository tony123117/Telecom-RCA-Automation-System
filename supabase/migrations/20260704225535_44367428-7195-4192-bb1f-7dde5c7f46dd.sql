
-- 1. Add user_id columns (nullable first, so existing rows survive)
ALTER TABLE public.rca_corrections      ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.rca_fme_mappings     ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.rca_learned_mappings ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.rca_export_history   ADD COLUMN IF NOT EXISTS user_id uuid;

-- 2. Drop old permissive policies
DROP POLICY IF EXISTS "Anyone can read corrections"       ON public.rca_corrections;
DROP POLICY IF EXISTS "Anyone can write corrections"      ON public.rca_corrections;
DROP POLICY IF EXISTS "Anyone can read fme mappings"      ON public.rca_fme_mappings;
DROP POLICY IF EXISTS "Anyone can write fme mappings"     ON public.rca_fme_mappings;
DROP POLICY IF EXISTS "Anyone can read learned mappings"  ON public.rca_learned_mappings;
DROP POLICY IF EXISTS "Anyone can write learned mappings" ON public.rca_learned_mappings;
DROP POLICY IF EXISTS "Anyone can insert export history"  ON public.rca_export_history;
DROP POLICY IF EXISTS "Anyone can read export history"    ON public.rca_export_history;

-- 3. Ensure RLS is on and only authenticated role has table grants
REVOKE ALL ON public.rca_corrections, public.rca_fme_mappings,
              public.rca_learned_mappings, public.rca_export_history FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.rca_corrections      TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rca_fme_mappings     TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rca_learned_mappings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rca_export_history   TO authenticated;
GRANT ALL ON public.rca_corrections, public.rca_fme_mappings,
             public.rca_learned_mappings, public.rca_export_history TO service_role;

ALTER TABLE public.rca_corrections      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rca_fme_mappings     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rca_learned_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rca_export_history   ENABLE ROW LEVEL SECURITY;

-- 4. Per-user policies (owner-only reads/writes)
CREATE POLICY "own rows: select" ON public.rca_corrections
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own rows: insert" ON public.rca_corrections
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own rows: update" ON public.rca_corrections
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own rows: delete" ON public.rca_corrections
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "own rows: select" ON public.rca_fme_mappings
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own rows: insert" ON public.rca_fme_mappings
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own rows: update" ON public.rca_fme_mappings
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own rows: delete" ON public.rca_fme_mappings
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "own rows: select" ON public.rca_learned_mappings
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own rows: insert" ON public.rca_learned_mappings
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own rows: update" ON public.rca_learned_mappings
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own rows: delete" ON public.rca_learned_mappings
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "own rows: select" ON public.rca_export_history
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own rows: insert" ON public.rca_export_history
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- 5. Composite uniqueness (per user) so upsert onConflict still works.
--    Drop legacy global uniques if present, add per-user uniques.
ALTER TABLE public.rca_fme_mappings     DROP CONSTRAINT IF EXISTS rca_fme_mappings_site_id_key;
ALTER TABLE public.rca_learned_mappings DROP CONSTRAINT IF EXISTS rca_learned_mappings_keyword_key;
ALTER TABLE public.rca_corrections      DROP CONSTRAINT IF EXISTS rca_corrections_keyword_key;

CREATE UNIQUE INDEX IF NOT EXISTS rca_fme_mappings_user_site_uk
  ON public.rca_fme_mappings (user_id, site_id);
CREATE UNIQUE INDEX IF NOT EXISTS rca_learned_mappings_user_keyword_uk
  ON public.rca_learned_mappings (user_id, keyword);
CREATE UNIQUE INDEX IF NOT EXISTS rca_corrections_user_keyword_uk
  ON public.rca_corrections (user_id, keyword);

-- 6. Helpful lookup index for history
CREATE INDEX IF NOT EXISTS rca_export_history_user_date_idx
  ON public.rca_export_history (user_id, report_date DESC);
