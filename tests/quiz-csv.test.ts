import { describe, it, expect } from 'vitest'
import Papa from 'papaparse'
import { validateQuizRows } from '@/lib/quiz-csv'

const parse = (csv: string) =>
  validateQuizRows(Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true }).data)

const HEADER = 'question,option_a,option_b,option_c,option_d,correct_answer,time_limit'

describe('quiz CSV import', () => {
  it('accepts a well-formed file', () => {
    const r = parse(`${HEADER}\nWhat is 2+2?,3,4,5,6,B,20\nCapital of BC?,Vancouver,Victoria,Kelowna,Surrey,B,`)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.questions).toHaveLength(2)
      expect(r.questions[0]).toMatchObject({ question: 'What is 2+2?', correct_answer: 'B', time_limit: '20' })
    }
  })

  it('accepts lower-case answers and makes them upper-case', () => {
    const r = parse(`${HEADER}\nQ,a,b,c,d,c,30`)
    expect(r.ok && r.questions[0].correct_answer).toBe('C')
  })

  it('handles commas inside quoted text', () => {
    const r = parse(`${HEADER}\n"Pick one: red, blue, or green?",red,blue,green,none,A,30`)
    expect(r.ok && r.questions[0].question).toBe('Pick one: red, blue, or green?')
  })

  it('works without the optional time_limit column', () => {
    const r = parse('question,option_a,option_b,option_c,option_d,correct_answer\nQ,a,b,c,d,D')
    expect(r.ok).toBe(true)
  })

  it('names the missing columns', () => {
    const r = parse('question,option_a,option_b,correct_answer\nQ,a,b,A')
    expect(r).toEqual({ ok: false, error: 'Missing columns: option_c, option_d' })
  })

  it('skips rows with a bad answer letter or a blank option, keeping the good ones', () => {
    const r = parse(`${HEADER}\nGood,a,b,c,d,A,30\nBad letter,a,b,c,d,E,30\nBlank option,a,,c,d,A,30`)
    expect(r.ok && r.questions.map(q => q.question)).toEqual(['Good'])
  })

  it('reports an error when no row is usable', () => {
    const r = parse(`${HEADER}\nQ,a,b,c,d,X,30`)
    expect(r.ok).toBe(false)
  })

  it('reports an error for an empty file', () => {
    expect(parse('').ok).toBe(false)
  })
})
