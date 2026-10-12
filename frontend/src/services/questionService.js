/**
 * questionService.js
 * Centralized service for fetching trivia questions with graceful fallback
 * to the bundled local questions dataset.
 */

import { supabase } from '../lib/supabase.js';
import localQuestions from '../data/questions.json';

/**
 * Fetches the questions bank from Supabase, seamlessly falling back
 * to the local bundled JSON dataset if offline or on network failure.
 * 
 * @returns {Promise<Array<Object>>}
 */
export async function fetchQuestionsBank() {
  try {
    const { data, error } = await supabase
      .from('questions')
      .select('*');

    if (!error && data && data.length > 0) {
      return data;
    }
    if (error) {
      console.warn('Supabase questions query warning, falling back to local dataset:', error.message);
    }
  } catch (err) {
    console.warn('Network error while querying questions, falling back to local dataset:', err);
  }

  return localQuestions;
}
