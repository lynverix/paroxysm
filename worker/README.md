# paroxysm AI worker

A tiny Cloudflare Worker that holds the AI API keys on the edge so paroxysm's static frontend stays keyless. It exposes an OpenAI-compatible endpoint:

- `GET /v1/models` — the model list the picker reads.
- `POST /v1/chat/completions` — `{ model, messages, stream }`, no `Authorization` needed from the browser.

It routes by model id across Cloudflare Workers AI (`env.AI`, no external key), Groq (`env.GROQ_API_KEY`), OpenRouter (`env.OPENROUTER_API_KEY`) and Google Gemini (`env.GEMINI_API_KEY`, called on its native endpoint with `x-goog-api-key` so the new `AQ.` auth keys work). If a provider fails (bad model id, rate limit, missing secret, outage) it falls back to a strong free Cloudflare model, so chat never breaks. Every reply carries `X-Model-Used` (what actually answered) and, on a fallback, `X-Paroxysm-Fallback` with the real error.

This folder is not part of paroxysm releases; it is deployed separately to Cloudflare.

## Deploy

1. Install Wrangler and sign in: `npm i -g wrangler` then `wrangler login`.
2. From this folder, set the secrets (free keys; skip any and those models just fall back to Cloudflare):
   - `wrangler secret put GROQ_API_KEY` (from console.groq.com)
   - `wrangler secret put OPENROUTER_API_KEY` (from openrouter.ai/keys)
   - `wrangler secret put GEMINI_API_KEY` (from aistudio.google.com/apikey — the new keys start with `AQ.`; use "Copy key" for the full value)
   The Workers AI binding is already declared in `wrangler.toml`.
3. `wrangler deploy`. Note the `https://paroxysm-ai.<you>.workers.dev` URL it prints.
4. Put that URL in `WORKER_URL` at the top of `paroxysm-ai.js`.
5. Optional, for the duck.ai models: run [x8rr/goose.ai](https://github.com/x8rr/goose.ai) on a server of your own, let through only requests to `/api/vqd` and `/api/chat` that carry an `X-Paroxysm-Key` header, then `wrangler secret put GOOSE_URL` (its https address) and `wrangler secret put GOOSE_KEY` (the header value). The worker passes `/duck/vqd` and `/duck/chat` on to it. Without these the duck models answer from Cloudflare.

Everything runs on Cloudflare's free tiers. Because all users share your keys, heavy use can hit Groq/Gemini rate limits; the Cloudflare fallback covers that.
