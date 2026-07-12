-- Multi-user RLS migration
-- Run this in your Supabase SQL Editor (one time only)

-- 1. Add user_id column to all tables (nullable, set by app on insert)
ALTER TABLE rca_fme_mappings      ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);
ALTER TABLE rca_learned_mappings  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);
ALTER TABLE rca_corrections       ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);
ALTER TABLE rca_export_history    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);

-- 2. Index user_id for fast filtering
CREATE INDEX IF NOT EXISTS idx_fme_mappings_user_id      ON rca_fme_mappings(user_id);
CREATE INDEX IF NOT EXISTS idx_learned_mappings_user_id  ON rca_learned_mappings(user_id);
CREATE INDEX IF NOT EXISTS idx_corrections_user_id       ON rca_corrections(user_id);
CREATE INDEX IF NOT EXISTS idx_export_history_user_id    ON rca_export_history(user_id);

-- 3. Enable Row Level Security on all tables
ALTER TABLE rca_fme_mappings      ENABLE ROW LEVEL SECURITY;
ALTER TABLE rca_learned_mappings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE rca_corrections       ENABLE ROW LEVEL SECURITY;
ALTER TABLE rca_export_history    ENABLE ROW LEVEL SECURITY;

-- 4. Drop existing policies (safe to re-run)
DROP POLICY IF EXISTS "Users can view their own fme mappings"      ON rca_fme_mappings;
DROP POLICY IF EXISTS "Users can insert their own fme mappings"    ON rca_fme_mappings;
DROP POLICY IF EXISTS "Users can update their own fme mappings"    ON rca_fme_mappings;
DROP POLICY IF EXISTS "Users can delete their own fme mappings"    ON rca_fme_mappings;

DROP POLICY IF EXISTS "Users can view their own learned mappings"  ON rca_learned_mappings;
DROP POLICY IF EXISTS "Users can insert their own learned mappings" ON rca_learned_mappings;
DROP POLICY IF EXISTS "Users can update their own learned mappings" ON rca_learned_mappings;
DROP POLICY IF EXISTS "Users can delete their own learned mappings" ON rca_learned_mappings;

DROP POLICY IF EXISTS "Users can view their own corrections"       ON rca_corrections;
DROP POLICY IF EXISTS "Users can insert their own corrections"     ON rca_corrections;
DROP POLICY IF EXISTS "Users can update their own corrections"     ON rca_corrections;
DROP POLICY IF EXISTS "Users can delete their own corrections"     ON rca_corrections;

DROP POLICY IF EXISTS "Users can view their own export history"    ON rca_export_history;
DROP POLICY IF EXISTS "Users can insert their own export history"  ON rca_export_history;

-- 5. Create RLS policies

-- rca_fme_mappings
CREATE POLICY "Users can view their own fme mappings" ON rca_fme_mappings
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "Users can insert their own fme mappings" ON rca_fme_mappings
  FOR INSERT WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update their own fme mappings" ON rca_fme_mappings
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can delete their own fme mappings" ON rca_fme_mappings
  FOR DELETE USING (user_id = auth.uid());

-- rca_learned_mappings
CREATE POLICY "Users can view their own learned mappings" ON rca_learned_mappings
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "Users can insert their own learned mappings" ON rca_learned_mappings
  FOR INSERT WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update their own learned mappings" ON rca_learned_mappings
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can delete their own learned mappings" ON rca_learned_mappings
  FOR DELETE USING (user_id = auth.uid());

-- rca_corrections
CREATE POLICY "Users can view their own corrections" ON rca_corrections
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "Users can insert their own corrections" ON rca_corrections
  FOR INSERT WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update their own corrections" ON rca_corrections
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can delete their own corrections" ON rca_corrections
  FOR DELETE USING (user_id = auth.uid());

-- rca_export_history (read-only + insert for most users)
CREATE POLICY "Users can view their own export history" ON rca_export_history
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "Users can insert their own export history" ON rca_export_history
  FOR INSERT WITH CHECK (user_id = auth.uid());

-- 6. Backfill existing rows with a placeholder user_id if needed
-- (Only run if you have existing data you want to keep accessible)
-- UPDATE rca_fme_mappings      SET user_id = '<your-user-uuid>' WHERE user_id = '' OR user_id IS NULL;
-- UPDATE rca_learned_mappings  SET user_id = '<your-user-uuid>' WHERE user_id = '' OR user_id IS NULL;
-- UPDATE rca_corrections       SET user_id = '<your-user-uuid>' WHERE user_id = '' OR user_id IS NULL;
-- UPDATE rca_export_history    SET user_id = '<your-user-uuid>' WHERE user_id = '' OR user_id IS NULL;
