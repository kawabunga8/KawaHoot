-- The anonymous player write policies (from the original supabase-schema.sql,
-- before the migrations directory existed) checked only content invariants
-- (is_claimed, is_pre_registered, score) — never which game the row belonged
-- to. The read-side policies were scoped to request_game_ids() in
-- 20260927120000_scope_game_reads_to_one_game.sql; these were missed. Found in
-- the 2026-09-29 security audit.
--
-- Normally low risk, since PostgREST only listens on 127.0.0.1. But
-- kawahoot-class's forwarder (:54529 -> 127.0.0.1:54521, see
-- ~/.claude/skills/kawahoot-class/forward.js) puts this same anon-key surface
-- on the classroom Wi-Fi for the whole class period. Without game_id scoping,
-- any device on that Wi-Fi holding the public anon key (visible in KawaHoot's
-- JS bundle) could insert/update/delete a players row in ANY game on the
-- server, not just the one it actually joined — bypassing the app's own
-- nickname/ownership checks (join/route.ts, claim-player/route.ts,
-- identify-player/route.ts), which are enforced server-side, not by a
-- database constraint.
--
-- game_id is never changed by any of these flows, so adding this predicate
-- cannot affect an update's before/after check consistency either way.
--
-- NOTE: the live "Anonymous can only update an unclaimed player" policy also
-- carries `with check (identity_verified = false)` — added directly against
-- the database at some point, not present in any migration file or in
-- supabase-schema.sql. Preserved here rather than silently dropped; see the
-- 2026-09-29 supabase-schema.sql refresh, which is the first place it's
-- actually documented.
drop policy if exists "Anonymous join creates only a fresh unclaimed row" on public.players;
create policy "Anonymous join creates only a fresh unclaimed row" on public.players
  for insert to anon
  with check (
    score = 0 and is_claimed = false and is_pre_registered = false
    and game_id in (select public.request_game_ids())
  );

drop policy if exists "Anonymous can only update an unclaimed player" on public.players;
create policy "Anonymous can only update an unclaimed player" on public.players
  for update to anon
  using (is_claimed = false and game_id in (select public.request_game_ids()))
  with check (identity_verified = false);

drop policy if exists "Anonymous can only delete an unclaimed roster placeholder" on public.players;
create policy "Anonymous can only delete an unclaimed roster placeholder" on public.players
  for delete to anon
  using (
    is_pre_registered = true and is_claimed = false
    and game_id in (select public.request_game_ids())
  );
