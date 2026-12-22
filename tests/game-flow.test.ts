/**
 * Plays a whole KawaHoot game through the real API routes — teacher creates a
 * game, three students join, everyone answers, the teacher reveals, shows
 * scores, moves on and ends — against an in-memory database. Also checks the
 * anti-cheating rules on answering.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from './helpers/fake-supabase'

const h = vi.hoisted(() => ({ db: null as any, teacherSignedIn: true }))

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => h.db.client() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.db.client() }))
vi.mock('@/lib/require-host', async () => {
  const { NextResponse } = await import('next/server')
  return {
    requireHost: async () =>
      h.teacherSignedIn ? null : NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }),
  }
})

import { POST as create } from '@/app/api/game/create/route'
import { POST as join } from '@/app/api/game/join/route'
import { POST as start } from '@/app/api/game/start/route'
import { POST as answer } from '@/app/api/game/answer/route'
import { POST as reveal } from '@/app/api/game/reveal/route'
import { POST as showScores } from '@/app/api/game/show-scores/route'
import { POST as nextQuestion } from '@/app/api/game/next-question/route'
import { POST as end } from '@/app/api/game/end/route'
import { GET as currentQuestion } from '@/app/api/game/current-question/route'

type Handler = (req: NextRequest) => Promise<Response>
async function call(handler: Handler, body: unknown) {
  const res = await handler(new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body) }))
  return { status: res.status, body: await res.json() }
}
async function getQuestion(gameId: string) {
  const res = await currentQuestion(new NextRequest(`http://localhost/api/game/current-question?gameId=${gameId}`))
  return (await res.json()).question
}

const T0 = new Date('2026-10-19T09:00:00Z').getTime()
const at = (ms: number) => vi.setSystemTime(T0 + ms)

const QUIZ = [
  { question: 'What is 2+2?', option_a: '3', option_b: '4', option_c: '5', option_d: '22', correct_answer: 'b', time_limit: '20' },
  { question: 'Capital of BC?', option_a: 'Vancouver', option_b: 'Victoria', option_c: 'Kelowna', option_d: 'Richmond', correct_answer: 'B', time_limit: '10' },
]

describe('a full KawaHoot game', () => {
  let gameId = ''
  let pin = ''
  const players: Record<string, string> = {}
  const db = () => h.db as FakeDb
  const game = () => db().rows('games').find(g => g.id === gameId)!
  const score = (name: string) => db().rows('players').find(p => p.id === players[name])!.score

  beforeAll(() => {
    h.db = new FakeDb()
    vi.useFakeTimers({ toFake: ['Date'] })
    at(0)
  })
  afterAll(() => { vi.useRealTimers() })

  it('will not let a signed-out visitor create a game', async () => {
    h.teacherSignedIn = false
    const r = await call(create, { title: 'Sneaky', questions: QUIZ })
    h.teacherSignedIn = true
    expect(r.status).toBe(401)
    expect(db().rows('games')).toHaveLength(0)
  })

  it('rejects a game with no questions', async () => {
    expect((await call(create, { title: 'Empty', questions: [] })).status).toBe(400)
  })

  it('teacher creates a game with a 6-digit PIN', async () => {
    const r = await call(create, { title: 'Math & Geography', questions: QUIZ })
    expect(r.status).toBe(200)
    gameId = r.body.gameId
    pin = r.body.pin
    expect(pin).toMatch(/^\d{6}$/)
    expect(game().status).toBe('waiting')
    const qs = db().rows('quiz_questions')
    expect(qs).toHaveLength(2)
    expect(qs[0].correct_answer).toBe('B') // lower-case 'b' was normalised
    expect(qs.map(q => q.time_limit)).toEqual([20, 10])
  })

  it('questions without a time_limit default to 30 seconds', async () => {
    const { time_limit: _omit, ...noLimit } = QUIZ[0]
    const r = await call(create, { title: 'Defaults', questions: [noLimit, { ...noLimit, time_limit: '' }] })
    const qs = db().rows('quiz_questions').filter(q => q.game_id === r.body.gameId)
    expect(qs.map(q => q.time_limit)).toEqual([30, 30])
  })

  it('three students join with nicknames', async () => {
    for (const name of ['Ava', 'Ben', 'Cal']) {
      const r = await call(join, { pin, nickname: name })
      expect(r.status).toBe(200)
      players[name] = r.body.playerId
    }
    expect(db().rows('players')).toHaveLength(3)
  })

  it('blocks duplicate nicknames (ignoring capitals), blank or long names, and wrong PINs', async () => {
    expect((await call(join, { pin, nickname: 'ava' })).status).toBe(409)
    expect((await call(join, { pin, nickname: '   ' })).status).toBe(400)
    expect((await call(join, { pin, nickname: 'x'.repeat(21) })).status).toBe(400)
    expect((await call(join, { pin: '000000', nickname: 'Dee' })).status).toBe(404)
    expect(db().rows('players')).toHaveLength(3)
  })

  it('teacher starts the game on question 1', async () => {
    expect((await call(start, { gameId })).status).toBe(200)
    expect(game()).toMatchObject({ status: 'question', current_question_index: 0 })
  })

  it('players cannot see the correct answer while the question is live', async () => {
    const q = await getQuestion(gameId)
    expect(q.question_text).toBe('What is 2+2?')
    expect(q).not.toHaveProperty('correct_answer')
  })

  it('scores answers by correctness and speed', async () => {
    const q1 = db().rows('quiz_questions')[0].id
    at(2_000) // Ava: correct after 2s of 20s → 500 + 500*0.9
    expect((await call(answer, { gameId, playerId: players.Ava, questionId: q1, selectedAnswer: 'B' })).body)
      .toMatchObject({ success: true, isCorrect: true, pointsEarned: 950 })
    at(10_000) // Ben: correct at halfway
    expect((await call(answer, { gameId, playerId: players.Ben, questionId: q1, selectedAnswer: 'B' })).body.pointsEarned).toBe(750)
    at(1_000) // Cal: fast but wrong
    expect((await call(answer, { gameId, playerId: players.Cal, questionId: q1, selectedAnswer: 'A' })).body)
      .toMatchObject({ isCorrect: false, pointsEarned: 0 })
    expect([score('Ava'), score('Ben'), score('Cal')]).toEqual([950, 750, 0])
  })

  it('does not let a player answer twice', async () => {
    const q1 = db().rows('quiz_questions')[0].id
    const r = await call(answer, { gameId, playerId: players.Cal, questionId: q1, selectedAnswer: 'B' })
    expect(r.status).toBe(409)
    expect(score('Cal')).toBe(0)
  })

  it('does not let a player answer a question that is not up yet', async () => {
    const q2 = db().rows('quiz_questions')[1].id
    const r = await call(answer, { gameId, playerId: players.Cal, questionId: q2, selectedAnswer: 'B' })
    expect(r.status).toBe(400)
    expect(r.body.error).toBe('Not the current question')
  })

  it('rejects answers from someone not in the game, and invalid letters', async () => {
    const q1 = db().rows('quiz_questions')[0].id
    expect((await call(answer, { gameId, playerId: 'stranger', questionId: q1, selectedAnswer: 'B' })).status).toBe(403)
    expect((await call(answer, { gameId, playerId: players.Ava, questionId: q1, selectedAnswer: 'E' })).status).toBe(400)
  })

  it('teacher reveals the answer; players can now see it and can no longer answer', async () => {
    expect((await call(reveal, { gameId })).status).toBe(200)
    expect(game().status).toBe('answer_reveal')
    expect((await getQuestion(gameId)).correct_answer).toBe('B')
    const q1 = db().rows('quiz_questions')[0].id
    const lateJoiner = (await call(join, { pin, nickname: 'Dee' })).body.playerId
    players.Dee = lateJoiner
    expect((await call(answer, { gameId, playerId: lateJoiner, questionId: q1, selectedAnswer: 'B' })).status).toBe(400)
  })

  it('teacher shows the leaderboard', async () => {
    expect((await call(showScores, { gameId })).status).toBe(200)
    expect(game().status).toBe('leaderboard')
  })

  it('teacher moves to question 2 and the clock restarts', async () => {
    at(60_000)
    const r = await call(nextQuestion, { gameId })
    expect(r.status).toBe(200)
    expect(game()).toMatchObject({ status: 'question', current_question_index: 1 })
    expect(new Date(game().current_question_started_at).getTime()).toBe(T0 + 60_000)
  })

  it('cannot jump backwards to question 1', async () => {
    expect((await call(nextQuestion, { gameId, targetIndex: 0 })).status).toBe(400)
  })

  it('rejects an answer that arrives after the time limit (plus 2s grace)', async () => {
    const q2 = db().rows('quiz_questions')[1].id
    at(60_000 + 12_500) // 10s limit + 2s grace has passed
    const r = await call(answer, { gameId, playerId: players.Cal, questionId: q2, selectedAnswer: 'B' })
    expect(r.status).toBe(400)
    expect(r.body.error).toBe('Time expired')
  })

  it('an answer inside the grace period counts but gets no speed bonus', async () => {
    const q2 = db().rows('quiz_questions')[1].id
    at(60_000 + 11_000)
    const r = await call(answer, { gameId, playerId: players.Ben, questionId: q2, selectedAnswer: 'B' })
    expect(r.body.pointsEarned).toBe(500)
  })

  it('a late joiner can answer question 2', async () => {
    const q2 = db().rows('quiz_questions')[1].id
    at(60_000) // instant
    const r = await call(answer, { gameId, playerId: players.Dee, questionId: q2, selectedAnswer: 'B' })
    expect(r.body.pointsEarned).toBe(1000)
  })

  it('there is no question 3', async () => {
    await call(reveal, { gameId })
    expect((await call(nextQuestion, { gameId })).body.error).toBe('No more questions')
  })

  it('teacher ends the game; final scores are right and the PIN stops working', async () => {
    expect((await call(end, { gameId })).status).toBe(200)
    expect(game().status).toBe('finished')
    expect({ Ava: score('Ava'), Ben: score('Ben'), Cal: score('Cal'), Dee: score('Dee') })
      .toEqual({ Ava: 950, Ben: 1250, Cal: 0, Dee: 1000 })
    expect((await call(join, { pin, nickname: 'Eve' })).status).toBe(404)
  })

  it('host-only actions are blocked for signed-out visitors', async () => {
    h.teacherSignedIn = false
    for (const route of [start, reveal, showScores, nextQuestion, end]) {
      expect((await call(route, { gameId })).status).toBe(401)
    }
    h.teacherSignedIn = true
  })
})
