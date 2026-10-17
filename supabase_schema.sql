-- تشغيل هذا الكود في محرر SQL الخاص بـ Supabase (SQL Editor)

-- 1. جدول الأسئلة
CREATE TABLE IF NOT EXISTS questions (
    id SERIAL PRIMARY KEY,
    category TEXT NOT NULL,
    points INTEGER NOT NULL,
    question_text TEXT NOT NULL,
    approved_answer TEXT NOT NULL,
    hint TEXT,
    ai_hint TEXT
);

-- 2. جدول الجلسات
CREATE TABLE IF NOT EXISTS game_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    round_id INTEGER DEFAULT 1,
    team_a_name TEXT NOT NULL,
    team_b_name TEXT NOT NULL,
    team_a_score INTEGER DEFAULT 0,
    team_b_score INTEGER DEFAULT 0,
    team_a_cards JSONB DEFAULT '["double", "shield", "steal"]'::jsonb,
    team_b_cards JSONB DEFAULT '["double", "trap", "expert"]'::jsonb,
    current_turn TEXT DEFAULT 'Team A',
    used_questions INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    used_tiles TEXT[] DEFAULT ARRAY[]::TEXT[],
    status TEXT DEFAULT 'active',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- تفعيل ميزة الريال تايم (Realtime) لجدول الجلسات لتتحدث الشاشات فوراً (بشكل آمن)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' 
        AND tablename = 'game_sessions'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE game_sessions;
    END IF;
END $$;

-- 3. صلاحيات وسياسات الأمان (Row Level Security - RLS)
-- لتمكين المتصفح والمستخدمين عبر المفتاح العام (anon key) من قراءة بنك الأسئلة واللعب
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read access to questions" ON questions;
CREATE POLICY "Allow public read access to questions" ON questions FOR SELECT USING (true);

ALTER TABLE game_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all access to game_sessions" ON game_sessions;
CREATE POLICY "Allow public all access to game_sessions" ON game_sessions FOR ALL USING (true) WITH CHECK (true);

-- 4. عروض مخصصة لكل فئة (Views) تظهر كجداول فرعية مستقلة في شريط لوحة تحكم Supabase
CREATE OR REPLACE VIEW questions_celebrities WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'مشاهير وشخصيات سورية';

CREATE OR REPLACE VIEW questions_drama WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'دراما وتلفزيون سوري';

CREATE OR REPLACE VIEW questions_proverbs WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'أمثال ومصطلحات محكية';

CREATE OR REPLACE VIEW questions_geography WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'جغرافيا ومعالم وآثار';

CREATE OR REPLACE VIEW questions_food WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'مطبخ ونَفَس أكل';

CREATE OR REPLACE VIEW questions_spacetoon WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'سبيستون وجيل الطيبين';
