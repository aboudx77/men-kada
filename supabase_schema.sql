-- تشغيل هذا الكود في محرر SQL الخاص بـ Supabase (SQL Editor)

-- 1. جدول الأسئلة
CREATE TABLE questions (
    id SERIAL PRIMARY KEY,
    category TEXT NOT NULL,
    points INTEGER NOT NULL,
    question_text TEXT NOT NULL,
    approved_answer TEXT NOT NULL,
    hint TEXT,
    ai_hint TEXT
);

-- 2. جدول الجلسات
CREATE TABLE game_sessions (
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

-- تفعيل ميزة الريال تايم (Realtime) لجدول الجلسات لتتحدث الشاشات فوراً
alter publication supabase_realtime add table game_sessions;
