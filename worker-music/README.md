# paroxysm music worker

A thin Cloudflare Worker that reverse-proxies the music API so paroxysm's static frontend
talks to a `*.workers.dev` URL instead of the real backend, keeping the backend host hidden
(it lives only in a secret, never in git) and avoiding frontend CORS. The frontend's worker
URL is then proxied through Scramjet, the same pattern as the AI page.

It is deliberately transparent: it forwards `/api/music/*` (method, query, `Range`, body) to
the backend and streams the response back untouched (status, headers, body), so ranged audio
(`HTTP 206`, `Content-Range`, seeking) keeps working. Everything outside `/api/music/*` 404s.

Backend routes it fronts (see the x8music backend README):
- `GET /api/music/search?q=&limit=&source=`
- `GET /api/music/stream?id=&source=&title=&artist=&duration=` (ranged audio)
- `GET /api/music/track`, `GET /api/music/manifest`
- `GET /api/music/browse`
- `GET /api/music/album/:id`, `/album/:id/similar`
- `GET /api/music/artist/:id`, `/artist/:id/similar`
- `GET /api/music/lookup/album?artist=&title=`, `/lookup/artist?name=`
- `GET /api/music/art?u=` (cached artwork proxy)
- `GET /api/music/ytm/audio/:id`
- `GET /api/music/source`, `POST /api/music/ping`

This folder is not part of paroxysm releases; it is deployed separately to Cloudflare.

## Deploy

1. Install Wrangler and sign in: `npm i -g wrangler` then `wrangler login`.
2. From this folder, set the backend origin (kept out of git):
   - `wrangler secret put MUSIC_BACKEND` → enter e.g. `https://paromusic.fasoclash.com`
3. `wrangler deploy`. Note the `https://paroxysm-music.<you>.workers.dev` URL it prints.
4. Put that URL in `MUSIC_API` at the top of `music.html` (no trailing slash). The page then
   calls `${MUSIC_API}/api/music/...` and Scramjet proxies that worker URL.

Runs on Cloudflare's free tier. The worker only forwards requests; it holds no keys. If the
backend is down or the secret is unset it returns a small JSON error.
