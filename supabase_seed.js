require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');

// يجب إنشاء ملف .env ووضع روابط Supabase فيه
// SUPABASE_URL=رابط_مشروعك
// SUPABASE_KEY=مفتاح_الوصول_الخاص_بك
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error("Please provide SUPABASE_URL and SUPABASE_KEY in a .env file");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

/**
 * Normalizes Arabic text for duplicate comparison (matches csvParser.js and admin-questions/index.ts).
 */
function normalizeArabicText(str = '') {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove tashkeel/harakat
    .replace(/[إأآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[.,!؟?;:—\-_'"`~()[\]{}]/g, '') // strip punctuation
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

async function seedData() {
  const rootDataPath = path.join(__dirname, 'syrian_trivia_questions.json');
  const fallbackDataPath = path.join(__dirname, 'frontend', 'src', 'data', 'questions.json');
  const dataPath = fs.existsSync(rootDataPath) ? rootDataPath : fallbackDataPath;

  if (!fs.existsSync(dataPath)) {
    console.error("No questions dataset found to seed.");
    return;
  }

  const rawData = fs.readFileSync(dataPath, 'utf8');
  const questionsList = JSON.parse(rawData);

  console.log("Clearing old questions...");
  const { error: deleteError } = await supabase.from('questions').delete().neq('id', 0);
  
  if (deleteError) {
    console.error("Error clearing questions:", deleteError);
    return;
  }

  // Format questions for Supabase insertion with preserved original IDs and canonical normalized_text
  const formattedQuestions = questionsList.map(q => ({
    id: q.id,
    category: q.category,
    points: q.points,
    question_text: q.question,
    normalized_text: normalizeArabicText(q.question),
    approved_answer: q.answer,
    hint: q.hint || '',
    ai_hint: q.ai_hint || ''
  }));

  console.log(`Inserting ${formattedQuestions.length} questions in batches...`);
  
  // Insert in batches of 50 to avoid payload limits
  const BATCH_SIZE = 50;
  for (let i = 0; i < formattedQuestions.length; i += BATCH_SIZE) {
    const batch = formattedQuestions.slice(i, i + BATCH_SIZE);
    const { error } = await supabase.from('questions').insert(batch);
    if (error) {
      console.error(`Error inserting batch ${i} - ${i + batch.length}:`, error);
      return;
    }
  }

  console.log("Successfully seeded all questions into Supabase with original IDs!");
}

seedData();
