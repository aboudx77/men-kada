/**
 * questionService.js
 * Centralized service for fetching trivia questions exclusively from Supabase database.
 */

import { supabase } from '../lib/supabase.js';

/**
 * Fetches the questions bank directly from the Supabase database.
 * 
 * @returns {Promise<Array<Object>>}
 */
export async function fetchQuestionsBank() {
  try {
    const { data, error } = await supabase
      .from('questions')
      .select('*');

    if (error) {
      console.error('Error fetching questions from Supabase:', error.message);
      return [];
    }

    if (data && data.length > 0) {
      // Normalize both schema conventions (question vs question_text, answer vs approved_answer)
      return data.map((q) => ({
        ...q,
        question: q.question || q.question_text || '',
        question_text: q.question_text || q.question || '',
        answer: q.answer || q.approved_answer || '',
        approved_answer: q.approved_answer || q.answer || '',
        hint: q.hint || '',
        ai_hint: q.ai_hint || ''
      }));
    }

    if (data && data.length === 0) {
      console.warn('Supabase returned 0 questions. Please ensure RLS policies are applied in Supabase SQL Editor.');
    }

    return [];
  } catch (err) {
    console.error('Network exception while querying questions from Supabase:', err);
    return [];
  }
}
