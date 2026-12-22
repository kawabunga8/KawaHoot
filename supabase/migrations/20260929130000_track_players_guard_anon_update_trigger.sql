-- The players_guard_anon_update trigger/function existed live (blocking an
-- anon UPDATE from changing score/team_id/game_id/is_pre_registered, on top
-- of whatever the RLS policy allows) but was never recorded in any migration
-- file or in supabase-schema.sql — found while refreshing that file after the
-- 2026-09-29 security audit. Without this, `supabase db reset` would silently
-- rebuild a database missing this guard. Recreating it here as a no-op
-- against the current live database, and as the actual source of truth going
-- forward.
create or replace function public.players_guard_anon_update() returns trigger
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
revoke execute on function public.players_guard_anon_update() from public, anon, authenticated;
drop trigger if exists players_guard_anon_update on public.players;
create trigger players_guard_anon_update before update on public.players
  for each row execute function public.players_guard_anon_update();
