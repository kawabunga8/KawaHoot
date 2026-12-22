-- Kawahoot Database Schema — full current-state snapshot
--
-- Regenerated 2026-09-29 from the live local database (supabase-local/kawahoot),
-- via `supabase db dump --local --schema public`, cross-checked against every
-- file in supabase/migrations/. The previous version of this file (from before
-- the migrations/ directory existed) had drifted badly: it predated four
-- migrations, and in one place (players.student_id's foreign key) was flatly
-- wrong for this project. See "Local schema.sql files are not authoritative"
-- — the same trap has bitten other RCS apps' schema.sql files too.
--
-- supabase/migrations/*.sql remains the actual source of truth (applied in
-- order by `supabase start`/`db reset`). This file is a flattened,
-- human-readable snapshot for reference — if the two ever disagree again,
-- trust the live database, not this file. Regenerate the same way if it
-- drifts again: `supabase db dump --local --schema public`, then reconcile
-- against pg_policies/\d before trusting it (this pass caught two undocumented
-- live changes — the `players_guard_anon_update` trigger and an extra
-- `with check` on one policy — that existed in the database but in no
-- migration file anywhere).

-- Games table
create table if not exists games (
  id uuid default gen_random_uuid() primary key,
  pin text not null unique,
  host_id text,
  title text not null,
  status text not null default 'waiting'
    check (status in ('waiting', 'question', 'answer_reveal', 'leaderboard', 'finished', 'paused')),
  current_question_index integer not null default -1,
  current_question_started_at timestamptz,
  next_game_id uuid,  -- set when host replays; players follow to this game
  mode text not null default 'individual' check (mode in ('individual', 'teams')),
  previous_status text,
  created_at timestamptz default now()
);

-- Quiz questions table. Deliberately NOT readable by anon: the row contains
-- correct_answer, so an "allow all" policy would hand every player the answer
-- key via the public REST API, no matter what the app fetches. Players get
-- questions through /api/game/current-question, which uses the service-role
-- key and withholds correct_answer until the host reveals it.
create table if not exists quiz_questions (
  id uuid default gen_random_uuid() primary key,
  game_id uuid not null references games(id) on delete cascade,
  question_text text not null,
  option_a text not null,
  option_b text not null,
  option_c text not null,
  option_d text not null,
  correct_answer char(1) not null check (correct_answer in ('A','B','C','D')),
  time_limit integer not null default 20,
  order_index integer not null,
  created_at timestamptz default now()
);

-- Teams table
create table if not exists teams (
  id uuid default gen_random_uuid() primary key,
  game_id uuid not null references games(id) on delete cascade,
  name text not null,
  color text not null default 'purple',
  created_at timestamptz default now()
);

-- Players table.
--
-- student_id: a Course Hub student id (public.students.id in the *shared*
-- Supabase project) — NOT a foreign key, and never was correctly one here.
-- KawaHoot moved to its own Supabase project on 2026-08-06; that other
-- project's students table is a different database and can't be referenced.
-- identity_verified is true only when the server confirmed the sign-in
-- (auto-claim, service role); picking a name from the roster manually is
-- honour-system and stays false. Only verified players may feed the learning
-- record (course-hub ADR-0001). Enforced by the players_guard_identity
-- trigger below, not by RLS alone.
create table if not exists players (
  id uuid default gen_random_uuid() primary key,
  game_id uuid not null references games(id) on delete cascade,
  nickname text not null,
  score integer not null default 0,
  team_id uuid references teams(id) on delete set null,
  is_pre_registered boolean not null default false,
  real_name text,
  is_claimed boolean not null default false,
  joined_at timestamptz default now(),
  student_id uuid,
  identity_verified boolean not null default false
);

-- Answers table
create table if not exists answers (
  id uuid default gen_random_uuid() primary key,
  game_id uuid not null references games(id) on delete cascade,
  player_id uuid not null references players(id) on delete cascade,
  question_id uuid not null references quiz_questions(id) on delete cascade,
  selected_answer char(1) not null check (selected_answer in ('A','B','C','D')),
  is_correct boolean not null default false,
  response_time_ms integer not null default 0,
  points_earned integer not null default 0,
  answered_at timestamptz default now(),
  unique(player_id, question_id)
);

-- Ad-hoc class lists for the host's roster UI — a lighter-weight companion to
-- Course Hub's own classes/students (which live in the *shared* project).
-- These are real tables in KawaHoot's own project; RLS-restricted to hosts,
-- see below.
create table if not exists kawahoot_classes (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  created_at timestamptz default now()
);
create table if not exists kawahoot_students (
  id uuid default gen_random_uuid() primary key,
  class_id uuid references kawahoot_classes(id) on delete cascade,
  full_name text not null,
  created_at timestamptz default now()
);

-- Indexes
create index if not exists idx_games_pin on games(pin);
create index if not exists idx_games_status on games(status);
create index if not exists idx_quiz_questions_game_id on quiz_questions(game_id);
create index if not exists idx_players_game_id on players(game_id);
create index if not exists idx_players_team_id on players(team_id);
create index if not exists idx_players_student_id on players(student_id);
create index if not exists players_game_student_idx on players(game_id, student_id);
create index if not exists idx_answers_question_id on answers(question_id);
create index if not exists idx_answers_player_id on answers(player_id);
create index if not exists idx_teams_game_id on teams(game_id);

-- Enable realtime on all game-facing tables
alter publication supabase_realtime add table games;
alter publication supabase_realtime add table players;
alter publication supabase_realtime add table answers;
alter publication supabase_realtime add table teams;

-- Required for filtered realtime subscriptions (filter by non-PK columns like game_id)
alter table games replica identity full;
alter table players replica identity full;
alter table answers replica identity full;
alter table quiz_questions replica identity full;
alter table teams replica identity full;

-- Atomic score increment used by /api/game/answer. Read-modify-write from the
-- app would lose points when two answers land at once, which is the normal
-- case in a live game.
create or replace function increment_player_score(player_id_param uuid, points_param integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update players set score = score + points_param where id = player_id_param;
end;
$$;

-- Only the server (service role) may ever set a player's identity. Browsers
-- use the publishable key, and anon may insert/update unclaimed players — this
-- trigger, not RLS, is what stops an anon insert/update from ever setting
-- student_id or identity_verified itself, even if a future RLS policy forgot
-- to guard it.
create or replace function players_guard_identity() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    if tg_op = 'INSERT' then
      new.student_id := null;
      new.identity_verified := false;
    elsif new.student_id is distinct from old.student_id
       or new.identity_verified is distinct from old.identity_verified then
      raise exception 'student identity can only be set by the server' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke execute on function players_guard_identity() from public, anon, authenticated;
drop trigger if exists players_guard_identity on players;
create trigger players_guard_identity before insert or update on players
  for each row execute function players_guard_identity();

-- Second layer, independent of the RLS UPDATE policy below: an anonymous
-- (no-session) player may change their own nickname and claim status, and
-- nothing else — not their score, which team they're on, which game they
-- belong to, or their pre-registered flag. Existed in the live database with
-- no migration recording it until this snapshot (2026-09-29 audit); written
-- here as its own tracked migration too, going forward.
create or replace function players_guard_anon_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- current_user is the database role the request runs as (anon for players with no
  -- session); unlike auth.role() it doesn't depend on JWT claims being present.
  if current_user = 'anon'
     and (new.score, new.team_id, new.game_id, new.is_pre_registered)
         is distinct from (old.score, old.team_id, old.game_id, old.is_pre_registered) then
    raise exception 'players may only change their name and claim status' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function players_guard_anon_update() from public, anon, authenticated;
drop trigger if exists players_guard_anon_update on players;
create trigger players_guard_anon_update before update on players
  for each row execute function players_guard_anon_update();

-- Anonymous reads travel as a request header, x-kawahoot-game, set by
-- createClient(gameId) in src/lib/supabase/{client,server}.ts — players have
-- no session, so this is how a read/write gets scoped to the one game a
-- device actually joined. request_game_ids() also covers the game a player
-- was replayed into ("Play again"), via games.next_game_id.
create or replace function request_game_id() returns uuid
language sql stable set search_path = '' as $$
  select case when h ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then h::uuid end
  from (select nullif(current_setting('request.headers', true), '')::json ->> 'x-kawahoot-game' as h) s
$$;
create or replace function request_game_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select g.id from games g where g.id = request_game_id()
  union
  select g.next_game_id from games g
   where g.id = request_game_id() and g.next_game_id is not null
$$;
revoke execute on function request_game_ids() from public;
grant execute on function request_game_id(), request_game_ids() to anon, authenticated;

-- Row Level Security
alter table games enable row level security;
alter table quiz_questions enable row level security;
alter table players enable row level security;
alter table answers enable row level security;
alter table teams enable row level security;
alter table kawahoot_classes enable row level security;
alter table kawahoot_students enable row level security;

-- games / teams / answers: reads stay open (needed for anonymous PIN lookup,
-- join, and the projector display view — see request_game_ids() above for how
-- reads are scoped to one game). Writes require a real @myrcs.ca host session;
-- every state-changing route (create, start, pause, reveal, next-question,
-- show-scores, restart, end, replay, team management) goes through
-- requireHost() and runs with an authenticated session. Answers are written
-- server-side with the service role in the normal flow, so "Hosts manage
-- answers" is defense-in-depth, not something any current flow depends on.
create policy "Players read their own game" on games
  for select to anon, authenticated
  using (id in (select request_game_ids()));
create policy "Hosts manage games" on games
  for all to authenticated
  using (lower(auth.jwt() ->> 'email') like '%@myrcs.ca')
  with check (lower(auth.jwt() ->> 'email') like '%@myrcs.ca');

create policy "Players read teams in their own game" on teams
  for select to anon, authenticated
  using (game_id in (select request_game_ids()));
create policy "Hosts manage teams" on teams
  for all to authenticated
  using (lower(auth.jwt() ->> 'email') like '%@myrcs.ca')
  with check (lower(auth.jwt() ->> 'email') like '%@myrcs.ca');

create policy "Players read answers in their own game" on answers
  for select to anon, authenticated
  using (game_id in (select request_game_ids()));
create policy "Hosts manage answers" on answers
  for all to authenticated
  using (lower(auth.jwt() ->> 'email') like '%@myrcs.ca')
  with check (lower(auth.jwt() ->> 'email') like '%@myrcs.ca');

-- quiz_questions: never anon-readable (see the table comment above). Only a
-- signed-in host reads or writes it directly; players get questions through
-- the service-role-backed API route instead.
create policy "Hosts read quiz_questions" on quiz_questions
  for select to authenticated using (true);
create policy "Hosts write quiz_questions" on quiz_questions
  for all to authenticated using (true) with check (true);

-- kawahoot_classes / kawahoot_students: host-only, full stop. The host page
-- edits these straight from the browser with the host's own signed-in
-- session; /api/classes reads them with the service role.
create policy "Hosts manage classes" on kawahoot_classes
  for all to authenticated
  using (lower(auth.jwt() ->> 'email') like '%@myrcs.ca')
  with check (lower(auth.jwt() ->> 'email') like '%@myrcs.ca');
create policy "Hosts manage class students" on kawahoot_students
  for all to authenticated
  using (lower(auth.jwt() ->> 'email') like '%@myrcs.ca')
  with check (lower(auth.jwt() ->> 'email') like '%@myrcs.ca');

-- players: real names stay visible during a live game by design (that's the
-- feature, same as a real Kahoot screen) — but not forever, and not writable
-- by anyone who isn't touching their own unclaimed row in their own game.
create policy "Players read players in their own game" on players
  for select to anon, authenticated
  using (
    game_id in (select request_game_ids())
    and exists (select 1 from games g where g.id = players.game_id and g.status <> 'finished')
  );
create policy "Hosts read all players" on players
  for select to authenticated
  using (lower(auth.jwt() ->> 'email') like '%@myrcs.ca');

create policy "Authenticated can insert players" on players
  for insert to authenticated with check (true);
-- Anonymous writes below are scoped to the requesting device's own game
-- (game_id in request_game_ids()) — added 2026-09-29 after a security audit
-- found the classroom-Wi-Fi forwarder (kawahoot-class) exposed these
-- otherwise-unscoped policies to every device on the network, not just
-- PostgREST's normal 127.0.0.1-only surface. See
-- supabase/migrations/20260929120000_scope_anonymous_player_writes_to_one_game.sql.
create policy "Anonymous join creates only a fresh unclaimed row" on players
  for insert to anon
  with check (
    score = 0 and is_claimed = false and is_pre_registered = false
    and game_id in (select request_game_ids())
  );

create policy "Authenticated can update players" on players
  for update to authenticated using (true) with check (true);
-- The `identity_verified = false` check existed live with no migration
-- recording it until this snapshot — preserved rather than dropped. It backs
-- up players_guard_identity(): even if that trigger were ever removed, this
-- still blocks an anon update from leaving a row identity_verified.
create policy "Anonymous can only update an unclaimed player" on players
  for update to anon
  using (is_claimed = false and game_id in (select request_game_ids()))
  with check (identity_verified = false);

create policy "Authenticated can delete players" on players
  for delete to authenticated using (true);
create policy "Anonymous can only delete an unclaimed roster placeholder" on players
  for delete to anon
  using (
    is_pre_registered = true and is_claimed = false
    and game_id in (select request_game_ids())
  );
