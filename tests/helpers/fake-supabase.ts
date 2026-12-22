/**
 * A tiny in-memory stand-in for the Supabase client, covering only the query
 * methods KawaHoot's API routes use. It lets the game routes run end to end
 * without Docker or a real database. It does not model RLS — the routes that
 * matter for cheating use the service-role client anyway.
 */
type Row = Record<string, any>
type Filter = (r: Row) => boolean

let idCounter = 0
const newId = (table: string) => `${table}-${++idCounter}`

const DEFAULTS: Record<string, () => Row> = {
  games: () => ({ mode: 'individual', current_question_started_at: null, next_game_id: null, host_id: null }),
  players: () => ({ score: 0, team_id: null, real_name: null, is_pre_registered: false, is_claimed: false, student_id: null, identity_verified: false }),
}

// Unique constraints that the routes rely on to block double submissions.
const UNIQUE: Record<string, string[][]> = {
  answers: [['player_id', 'question_id']],
  players: [['game_id', 'nickname']],
  games: [['pin']],
}

export class FakeDb {
  tables: Record<string, Row[]> = { games: [], quiz_questions: [], players: [], answers: [], teams: [] }

  rows(table: string) {
    return (this.tables[table] ??= [])
  }

  client() {
    return {
      from: (table: string) => new Query(this, table),
      rpc: async (fn: string, args: Row) => {
        if (fn === 'increment_player_score') {
          const p = this.rows('players').find(r => r.id === args.player_id_param)
          if (!p) return { data: null, error: { message: 'player not found' } }
          p.score += args.points_param
          return { data: null, error: null }
        }
        return { data: null, error: { message: `unknown rpc ${fn}` } }
      },
    }
  }
}

class Query {
  private filters: Filter[] = []
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private payload: Row | Row[] | null = null
  private orderBy: string | null = null
  private mode: 'many' | 'single' | 'maybeSingle' = 'many'

  constructor(private db: FakeDb, private table: string) {}

  select(_cols?: string) { return this }
  insert(rows: Row | Row[]) { this.op = 'insert'; this.payload = rows; return this }
  update(values: Row) { this.op = 'update'; this.payload = values; return this }
  delete() { this.op = 'delete'; return this }
  eq(col: string, v: unknown) { this.filters.push(r => r[col] === v); return this }
  in(col: string, vs: unknown[]) { this.filters.push(r => vs.includes(r[col])); return this }
  not(col: string, op: string, v: unknown) {
    if (op === 'is' && v === null) this.filters.push(r => r[col] !== null && r[col] !== undefined)
    else this.filters.push(r => r[col] !== v)
    return this
  }
  order(col: string) { this.orderBy = col; return this }
  single() { this.mode = 'single'; return this.run() }
  maybeSingle() { this.mode = 'maybeSingle'; return this.run() }
  then<T>(resolve: (v: any) => T, reject?: (e: unknown) => T) { return this.run().then(resolve, reject) }

  private match() { return this.db.rows(this.table).filter(r => this.filters.every(f => f(r))) }

  private async run(): Promise<{ data: any; error: any }> {
    let result: Row[]
    if (this.op === 'insert') {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload!]
      const created: Row[] = []
      for (const r of incoming) {
        const row = { id: newId(this.table), created_at: new Date().toISOString(), ...(DEFAULTS[this.table]?.() ?? {}), ...r }
        const clash = (UNIQUE[this.table] ?? []).some(cols =>
          [...this.db.rows(this.table), ...created].some(e => cols.every(c => e[c] === row[c])))
        if (clash) return { data: null, error: { code: '23505', message: 'duplicate key value' } }
        created.push(row)
      }
      this.db.rows(this.table).push(...created)
      result = created
    } else if (this.op === 'update') {
      result = this.match()
      result.forEach(r => Object.assign(r, this.payload))
    } else if (this.op === 'delete') {
      result = this.match()
      this.db.tables[this.table] = this.db.rows(this.table).filter(r => !result.includes(r))
    } else {
      result = this.match()
      if (this.orderBy) {
        const k = this.orderBy
        result = [...result].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0))
      }
    }
    const copy = result.map(r => ({ ...r }))
    if (this.mode === 'many') return { data: copy, error: null }
    if (copy.length === 1) return { data: copy[0], error: null }
    if (copy.length === 0 && this.mode === 'maybeSingle') return { data: null, error: null }
    return { data: null, error: { code: 'PGRST116', message: `expected 1 row, got ${copy.length}` } }
  }
}
