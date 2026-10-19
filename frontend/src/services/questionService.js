/**
 * questionService.js
 * Centralized service for fetching trivia questions exclusively from Supabase database.
 */

import { supabase } from '../lib/supabase.js';

/**
 * Fetches the questions bank directly from the Supabase database.
 * 
 * @param {Object} [options]
 * @param {boolean} [options.withStatus=false] - When true, returns { data, error, isEmpty }
 * @param {Object} [options.client] - Optional Supabase client override for testing or custom scope
 * @returns {Promise<Array<Object>|{ data: Array<Object>, error: string|null, isEmpty: boolean }>}
 */
export async function fetchQuestionsBank({ withStatus = false, client = null } = {}) {
  const activeClient = client || supabase;

  try {
    const { data, error } = await activeClient
      .from('questions')
      .select('*');

    if (error) {
      console.error('Error fetching questions from Supabase:', error.message);
      if (withStatus) {
        return { data: [], error: error.message, isEmpty: false };
      }
      return [];
    }

    if (data && data.length > 0) {
      // Normalize both schema conventions (question vs question_text, answer vs approved_answer)
      const normalized = data.map((q) => ({
        ...q,
        question: q.question || q.question_text || '',
        question_text: q.question_text || q.question || '',
        answer: q.answer || q.approved_answer || '',
        approved_answer: q.approved_answer || q.answer || '',
        hint: q.hint || '',
        ai_hint: q.ai_hint || ''
      }));

      if (withStatus) {
        return { data: normalized, error: null, isEmpty: false };
      }
      return normalized;
    }

    if (data && data.length === 0) {
      console.warn('Supabase returned 0 questions. Please ensure RLS policies are applied in Supabase SQL Editor.');
      if (withStatus) {
        return { data: [], error: null, isEmpty: true };
      }
      return [];
    }

    if (withStatus) {
      return { data: [], error: null, isEmpty: true };
    }
    return [];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Network exception while querying questions from Supabase:', err);
    if (withStatus) {
      return { data: [], error: msg, isEmpty: false };
    }
    return [];
  }
}
