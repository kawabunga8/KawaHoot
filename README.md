# KawaHoot

A Kahoot-style classroom quiz game for Richmond Christian School. Students join
with a PIN; the teacher hosts from a control panel and a projector view.

Built with Next.js 16, Supabase and Tailwind. See [CLAUDE.md](./CLAUDE.md) for
architecture, sign-in and access rules.

## Run it

KawaHoot runs on the laptop with its own local Supabase stack. Class rosters come
from Course Hub, so start that too (port 3005).

```bash
colima start
cd ~/Repos-folder/supabase-local/kawahoot && supabase start
cd ~/Repos-folder/KawaHoot
npm install          # first time only
npm run dev -- --port 3008
```

Open http://localhost:3008. Teachers host at `/host` with an `@myrcs.ca` account.

Copy `.env.local.example` to `.env.local` for the Supabase settings, and add the
Course Hub and Group Maker settings listed in `CLAUDE.md`. Never commit it.

## Students joining on the same Wi-Fi

Students open the address shown in the lobby (`http://<laptop-ip>:3008`). School
Wi-Fi that isolates devices from each other will block this. Restart the app
after changing networks.

## Tests

```bash
npm test
npm run lint
```
