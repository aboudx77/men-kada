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

async function seedData() {
  const dataPath = path.join(__dirname, 'syrian_trivia_questions.json');
  const rawData = fs.readFileSync(dataPath, 'utf8');
  const questionsList = JSON.parse(rawData);

  console.log("Clearing old questions...");
  const { error: deleteError } = await supabase.from('questions').delete().neq('id', 0);
  
  if (deleteError) {
    console.error("Error clearing questions:", deleteError);
    return;
  }

  // Format questions for Supabase insertion
  const formattedQuestions = questionsList.map(q => ({
    category: q.category,
    points: q.points,
    question_text: q.question,
    approved_answer: q.answer,
    hint: q.hint || '',
    ai_hint: q.ai_hint || ''
  }));

  console.log(`Inserting ${formattedQuestions.length} questions...`);
  
  const { data, error } = await supabase.from('questions').insert(formattedQuestions);

  if (error) {
    console.error("Error inserting questions:", error);
  } else {
    console.log("Successfully seeded questions into Supabase!");
  }
}

seedData();
