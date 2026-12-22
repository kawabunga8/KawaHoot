import type { CSVRow } from '@/types'

export const REQUIRED_QUIZ_COLUMNS = [
  'question', 'option_a', 'option_b', 'option_c', 'option_d', 'correct_answer',
] as const

export type QuizCsvResult =
  | { ok: true; questions: CSVRow[] }
  | { ok: false; error: string }

/**
 * Checks rows parsed from a quiz CSV (Papa.parse with header: true) and keeps
 * only the usable questions. Pure so it can be tested without a browser.
 */
export function validateQuizRows(rows: Partial<CSVRow>[]): QuizCsvResult {
  const headers = Object.keys(rows[0] || {})
  const missing = REQUIRED_QUIZ_COLUMNS.filter(c => !headers.includes(c))
  if (missing.length) {
    return { ok: false, error: `Missing columns: ${missing.join(', ')}` }
  }
  const questions = rows
    .filter(r =>
      r.question && r.option_a && r.option_b && r.option_c && r.option_d &&
      ['A', 'B', 'C', 'D'].includes(r.correct_answer?.toUpperCase?.() ?? ''),
    )
    .map(r => ({ ...r, correct_answer: r.correct_answer!.toUpperCase() }) as CSVRow)
  if (!questions.length) {
    return { ok: false, error: 'No valid questions found. Check correct_answer must be A, B, C, or D.' }
  }
  return { ok: true, questions }
}
