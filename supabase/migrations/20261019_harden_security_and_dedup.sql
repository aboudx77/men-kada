-- ==============================================================================
-- Migration: 20261019_harden_security_and_dedup.sql
-- Project: Men Kada (مين قدا)
-- Description:
--   1. Implements canonical Arabic text normalization function in PostgreSQL.
--   2. Safely backfills normalized_text for legacy questions where missing.
--   3. Checks for duplicates before attempting to create the unique index.
--   4. Creates unique index idx_questions_normalized_text atomically if no duplicates exist.
--   5. Hardens Row Level Security (RLS) on game_sessions:
--      - Removes overly permissive "FOR ALL" policy.
--      - Grants public SELECT, INSERT, and UPDATE for active gameplay.
--      - Strictly disallows public DELETE (prevents malicious session wiping).
--
-- Safety:
--   - Non-destructive: does not delete any questions or game sessions.
--   - Rollback instructions provided at bottom of file.
--   - DO NOT run automatically in production without operator review.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Canonical Arabic Text Normalization Function
-- Matches exactly the logic in supabase/functions/admin-questions/dedup.ts
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION normalize_arabic_text(input_text TEXT)
RETURNS TEXT AS $$
DECLARE
    cleaned TEXT;
BEGIN
    IF input_text IS NULL OR trim(input_text) = '' THEN
        RETURN '';
    END IF;

    cleaned := input_text;

    -- Strip Arabic diacritics / harakat (Fatha, Damma, Kasra, Sukun, Tanween, Shadda, Dagger Alif)
    cleaned := regexp_replace(cleaned, '[\u064B-\u065F\u0670]', '', 'g');

    -- Standardize all Alif variants (إ, أ, آ, ا) to bare Alif (ا)
    cleaned := regexp_replace(cleaned, '[إأآا]', 'ا', 'g');

    -- Standardize Taa Marbuta (ة) to Haa (ه)
    cleaned := regexp_replace(cleaned, 'ة', 'ه', 'g');

    -- Standardize Alif Maqsura (ى) to Yaa (ي)
    cleaned := regexp_replace(cleaned, 'ى', 'ي', 'g');

    -- Strip punctuation marks (Arabic and English question marks, commas, periods, quotes, dashes, brackets)
    cleaned := regexp_replace(cleaned, '[.,!؟?;:—\-_''"`~()[\]{}]', '', 'g');

    -- Collapse repeated whitespace and trim
    cleaned := regexp_replace(cleaned, '\s+', ' ', 'g');

    RETURN lower(trim(cleaned));
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ------------------------------------------------------------------------------
-- 2. Add normalized_text column and backfill legacy questions
-- ------------------------------------------------------------------------------
ALTER TABLE questions ADD COLUMN IF NOT EXISTS normalized_text TEXT;

-- Safely backfill any rows where normalized_text is currently NULL or empty
UPDATE questions
SET normalized_text = normalize_arabic_text(COALESCE(question_text, ''))
WHERE normalized_text IS NULL OR normalized_text = '';

-- ------------------------------------------------------------------------------
-- 3. Duplicate pre-check and atomic unique index creation
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    dup_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO dup_count
    FROM (
        SELECT normalized_text, COUNT(*) AS occurrences
        FROM questions
        WHERE normalized_text IS NOT NULL AND normalized_text <> ''
        GROUP BY normalized_text
        HAVING COUNT(*) > 1
    ) dups;

    IF dup_count > 0 THEN
        RAISE WARNING 'WARNING: Found % duplicate normalized question text group(s) in questions table. idx_questions_normalized_text cannot be created until duplicates are resolved.', dup_count;
    ELSE
        -- Safe: no duplicates exist, apply the unique index atomically
        CREATE UNIQUE INDEX IF NOT EXISTS idx_questions_normalized_text ON questions (normalized_text);
        RAISE NOTICE 'SUCCESS: Unique index idx_questions_normalized_text successfully applied.';
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4. Harden Row Level Security (RLS) on game_sessions
-- Prevents unauthorized DELETE while preserving SELECT, INSERT, and UPDATE for gameplay.
-- ------------------------------------------------------------------------------
ALTER TABLE game_sessions ENABLE ROW LEVEL SECURITY;

-- Drop previous overly permissive ALL policy if present
DROP POLICY IF EXISTS "Allow public all access to game_sessions" ON game_sessions;
DROP POLICY IF EXISTS "Allow public read game_sessions" ON game_sessions;
DROP POLICY IF EXISTS "Allow public insert game_sessions" ON game_sessions;
DROP POLICY IF EXISTS "Allow public update game_sessions" ON game_sessions;

-- 4a. Allow public to read game sessions (required for Realtime sync and match screen)
CREATE POLICY "Allow public read game_sessions"
ON game_sessions FOR SELECT
USING (true);

-- 4b. Allow public to create new game sessions
CREATE POLICY "Allow public insert game_sessions"
ON game_sessions FOR INSERT
WITH CHECK (true);

-- 4c. Allow public to update game sessions during active match (scores, turns, used tiles/questions)
CREATE POLICY "Allow public update game_sessions"
ON game_sessions FOR UPDATE
USING (true)
WITH CHECK (true);

-- 4d. STRICT: No DELETE policy is defined for public role.
-- Under PostgreSQL RLS, lack of DELETE policy means DELETE by anon/public role is DENIED.
-- Only service_role (backend admin) can delete records if needed.

-- ==============================================================================
-- ROLLBACK INSTRUCTIONS (In case of unexpected issue in production):
--
-- To revert RLS policies to previous state:
--   DROP POLICY IF EXISTS "Allow public read game_sessions" ON game_sessions;
--   DROP POLICY IF EXISTS "Allow public insert game_sessions" ON game_sessions;
--   DROP POLICY IF EXISTS "Allow public update game_sessions" ON game_sessions;
--   CREATE POLICY "Allow public all access to game_sessions" ON game_sessions FOR ALL USING (true) WITH CHECK (true);
--
-- To revert unique index:
--   DROP INDEX IF EXISTS idx_questions_normalized_text;
-- ==============================================================================
