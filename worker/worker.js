// paroxysm AI edge proxy: keeps the API keys on Cloudflare and gives the browser a keyless OpenAI-compatible endpoint
// routes by model id across Cloudflare Workers AI (env.AI, no key), Groq (env.GROQ_API_KEY), OpenRouter (env.OPENROUTER_API_KEY) and Google Gemini (env.GEMINI_API_KEY)
// duck.ai models go through goose.ai on our own server (env.GOOSE_URL + env.GOOSE_KEY): the page solves duck's challenge so /duck/* only passes requests on
// deploy: see README.md. set secrets with `wrangler secret put GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`; the AI binding is in wrangler.toml
// every reply carries X-Model-Used (what actually answered); a server-side fallback to Cloudflare sets X-Paroxysm-Fallback with the real error

const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Expose-Headers": "X-Model-Used, X-Paroxysm-Fallback"
};

// free models confirmed working on this deployment (2026-12-15 live test). ids are paroxysm's, target is the provider's slug
// errors are surfaced via X-Paroxysm-Fallback, never hidden; dead/empty slugs were removed after testing
const MODELS = [
    { id: "groq-gpt-oss-120b", name: "GPT-OSS 120B (Groq)", provider: "groq", target: "openai/gpt-oss-120b", vision: false },
    { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", provider: "gemini", target: "gemini-3.8-flash", vision: true },
    { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", provider: "gemini", target: "gemini-4-hydrogen", vision: true },
    { id: "cf-llama-3.3-70b", name: "Llama 3.3 70B (Cloudflare)", provider: "cloudflare", target: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", vision: false },
    { id: "or-glm-5.3", name: "GLM 5.3 (OpenRouter)", provider: "openrouter", target: "z-ai/glm-5.3:free", vision: false },
    { id: "or-nemotron-3.5-lightning", name: "Nemotron 3.5 Lightning (OpenRouter)", provider: "openrouter", target: "nvidia/nemotron-3.5-lightning:free", vision: false },
    { id: "groq-qwen-3.8-27b", name: "Qwen 3.8 27B (Groq)", provider: "groq", target: "qwen/qwen3.8-27b", vision: false },
    { id: "groq-gpt-oss-20b", name: "GPT-OSS 20B (Groq)", provider: "groq", target: "openai/gpt-oss-20b", vision: false },
    { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", provider: "gemini", target: "gemini-3.5-flash-lite", vision: true },
    { id: "or-auto", name: "OpenRouter Auto (free)", provider: "openrouter", target: "openrouter/free", vision: false },
    { id: "duck-gpt-6-luna", name: "GPT-6 Luna", provider: "duck", target: "gpt-6-luna", vision: false },
    { id: "duck-claude-haiku-5.5", name: "Claude Haiku 5.5", provider: "duck", target: "claude-haiku-5-5", vision: false },
    { id: "duck-gpt-5.4-mini", name: "GPT-5.4 Mini", provider: "duck", target: "gpt-5.4-mini", vision: false },
    { id: "duck-mistral-small", name: "Mistral Small", provider: "duck", target: "mistral-small-2603", vision: false },
    { id: "duck-gemma-4-31b", name: "Gemma 4 31B", provider: "duck", target: "tinfoil/gemma4-31b", vision: false }
];
const byId = id => MODELS.find(m => m.id === id);
// reliable, keyless, free fallback (confirmed to stream real text)
const FALLBACK = { id: "cf-llama-3.3-70b", name: "Llama 3.3 70B (Cloudflare)", target: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" };

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
// re-wrap a response with extra headers (bodies are streams, so we rebuild the Response)
function withHeaders(res, extra) {
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(extra)) if (v != null) headers.set(k, String(v).replace(/[\r\n]+/g, " ").slice(0, 300));
    return new Response(res.body, { status: res.status, headers });
}

// turn Cloudflare Workers AI output into an OpenAI chat.completion(.chunk)
function cfChunk(content) {
    return { object: "chat.completion.chunk", choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: null }] };
}
function cfStreamToOpenAI(cfStream) {
    const dec = new TextDecoder(), enc = new TextEncoder();
    let buf = "";
    return cfStream.pipeThrough(new TransformStream({
        transform(chunk, controller) {
            buf += dec.decode(chunk, { stream: true });
            let nl;
            while ((nl = buf.indexOf("\n")) >= 0) {
                const line = buf.slice(0, nl).trim();
                buf = buf.slice(nl + 1);
                if (!line.startsWith("data:")) continue;
                const data = line.slice(5).trim();
                if (!data || data === "[DONE]") continue; // flush emits the single [DONE]
                try {
                    const j = JSON.parse(data);
                    if (j.response) controller.enqueue(enc.encode("data: " + JSON.stringify(cfChunk(j.response)) + "\n\n"));
                } catch {}
            }
        },
        flush(controller) { controller.enqueue(enc.encode("data: [DONE]\n\n")); }
    }));
}

// OpenAI messages -> Gemini contents (+ systemInstruction); handles text and data-URL images
function toGemini(messages) {
    const contents = [];
    let system = null;
    for (const m of messages) {
        if (m.role === "system") { system = { parts: [{ text: typeof m.content === "string" ? m.content : "" }] }; continue; }
        const parts = [];
        if (typeof m.content === "string") parts.push({ text: m.content });
        else if (Array.isArray(m.content)) for (const part of m.content) {
            if (part.type === "text") parts.push({ text: part.text || "" });
            else if (part.type === "image_url") {
                const mm = /^data:([^;]+);base64,(.+)$/.exec(part.image_url?.url || "");
                if (mm) parts.push({ inlineData: { mimeType: mm[1], data: mm[2] } });
            }
        }
        contents.push({ role: m.role === "assistant" ? "model" : "user", parts });
    }
    return { contents, system };
}
function geminiStreamToOpenAI(stream) {
    const dec = new TextDecoder(), enc = new TextEncoder();
    let buf = "";
    return stream.pipeThrough(new TransformStream({
        transform(chunk, controller) {
            buf += dec.decode(chunk, { stream: true });
            let nl;
            while ((nl = buf.indexOf("\n")) >= 0) {
                const line = buf.slice(0, nl).trim();
                buf = buf.slice(nl + 1);
                if (!line.startsWith("data:")) continue;
                const data = line.slice(5).trim();
                if (!data || data === "[DONE]") continue;
                try {
                    const j = JSON.parse(data);
                    const t = (j.candidates?.[0]?.content?.parts || []).map(p => p.text).filter(Boolean).join("");
                    if (t) controller.enqueue(enc.encode("data: " + JSON.stringify(cfChunk(t)) + "\n\n"));
                } catch {}
            }
        },
        flush(controller) { controller.enqueue(enc.encode("data: [DONE]\n\n")); }
    }));
}
// native Gemini endpoint with x-goog-api-key (works with the new AQ. auth keys); throws so the caller can fall back
async function runGemini(env, target, messages, stream) {
    if (!env.GEMINI_API_KEY) throw new Error("missing API key secret");
    const { contents, system } = toGemini(messages);
    const body = { contents };
    if (system) body.systemInstruction = system;
    const method = stream ? "streamGenerateContent" : "generateContent";
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" + target + ":" + method + (stream ? "?alt=sse" : "");
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY }, body: JSON.stringify(body) });
    if (!res.ok) { const t = await res.text().catch(() => ""); throw new Error("HTTP " + res.status + " " + t.slice(0, 200)); }
    if (stream) return new Response(geminiStreamToOpenAI(res.body), { headers: { ...CORS, "Content-Type": "text/event-stream" } });
    const j = await res.json();
    const content = (j.candidates?.[0]?.content?.parts || []).map(p => p.text).filter(Boolean).join("");
    return json({ object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] });
}

async function runCloudflare(env, target, messages, stream) {
    if (!env.AI) throw new Error("the AI binding is not configured");
    const out = await env.AI.run(target, { messages, stream, max_tokens: 2048 });
    if (stream) {
        return new Response(cfStreamToOpenAI(out), { headers: { ...CORS, "Content-Type": "text/event-stream" } });
    }
    const content = typeof out === "string" ? out : (out.response ?? "");
    if (!content) throw new Error("empty response from " + target); // let the caller fall back instead of returning blank
    return json({ object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] });
}

// forward to an OpenAI-compatible upstream (Groq, OpenRouter); throws so the caller can fall back
async function runUpstream(url, key, body, extraHeaders = {}) {
    if (!key) throw new Error("missing API key secret");
    const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + key, ...extraHeaders },
        body: JSON.stringify(body)
    });
    if (!res.ok) { const t = await res.text().catch(() => ""); throw new Error("HTTP " + res.status + " " + t.slice(0, 200)); }
    return new Response(res.body, { status: res.status, headers: { ...CORS, "Content-Type": res.headers.get("content-type") || "text/event-stream" } });
}

async function chat(request, env) {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid JSON body" }, 400); }
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const stream = body.stream !== false;
    const model = byId(body.model) || MODELS[0];

    const route = () => {
        if (model.provider === "groq") return runUpstream("https://api.groq.com/openai/v1/chat/completions", env.GROQ_API_KEY, { model: model.target, messages, stream });
        if (model.provider === "openrouter") return runUpstream("https://openrouter.ai/api/v1/chat/completions", env.OPENROUTER_API_KEY, { model: model.target, messages, stream }, { "X-Title": "paroxysm", "HTTP-Referer": "https://github.com/lynverix/paroxysm" });
        if (model.provider === "gemini") return runGemini(env, model.target, messages, stream);
        if (model.provider === "duck") throw new Error("duck.ai models need the page's challenge; use /duck/chat");
        return runCloudflare(env, model.target, messages, stream);
    };

    try {
        const res = await route();
        return withHeaders(res, { "X-Model-Used": model.name });
    } catch (err) {
        // the chosen provider failed (bad model id, rate limit, missing secret, outage): log the real error and fall back to a strong Cloudflare model
        console.log("[paroxysm-worker] " + model.id + " (" + model.target + ") failed: " + err.message + " — falling back to " + FALLBACK.target);
        try {
            const res = await runCloudflare(env, FALLBACK.target, messages, stream);
            return withHeaders(res, { "X-Model-Used": FALLBACK.name, "X-Paroxysm-Fallback": model.id + ": " + err.message });
        } catch (err2) {
            return json({ error: { message: "every provider failed: " + err.message + " / " + err2.message } }, 502);
        }
    }
}

// pass through to goose.ai; the key stays here so only this worker can reach it
async function goose(env, path, init = {}) {
    if (!env.GOOSE_URL || !env.GOOSE_KEY) return json({ error: "duck.ai is not set up on this worker" }, 503);
    try {
        const res = await fetch(env.GOOSE_URL.replace(/\/$/, "") + path, { ...init, headers: { ...init.headers, "X-Paroxysm-Key": env.GOOSE_KEY } });
        return new Response(res.body, { status: res.status, headers: { ...CORS, "Content-Type": res.headers.get("content-type") || "application/json" } });
    } catch (err) {
        return json({ error: "duck.ai server unreachable: " + err.message }, 502);
    }
}

export default {
    async fetch(request, env) {
        if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
        const url = new URL(request.url);
        if (url.pathname === "/v1/models") {
            return json({ object: "list", data: MODELS.map(({ id, name, provider, target, vision }) => ({ id, name, provider, vision, ...(provider === "duck" ? { target } : {}) })) });
        }
        if (url.pathname === "/duck/vqd" && request.method === "GET") return goose(env, "/api/vqd");
        if (url.pathname === "/duck/chat" && request.method === "POST") {
            return goose(env, "/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: await request.text() });
        }
        if (url.pathname === "/v1/chat/completions" && request.method === "POST") {
            return chat(request, env);
        }
        return json({ error: "not found" }, 404);
    }
};
