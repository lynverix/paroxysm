// AI engine for assistant.html (window.paroxysmAI)
// keyless: every model goes through our Cloudflare Worker, which holds the API keys on the edge; always via the proxy
(() => {
    "use strict";

    const LS = { settings: "paroxysm:ai", usage: "paroxysm:ai-usage" };
    const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v && typeof v === "object" ? { ...d, ...v } : { ...d }; } catch { return { ...d }; } };
    const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

    const CAP = 100; // hard daily message limit; shared free service
    const DEFAULT_MODEL = "gemini-3.5-flash-lite"; // reliable free pick (15 RPM / 500 a day) for new chats
    const DEFAULTS = { model: "", instructions: "" };
    const settings = { get: () => ({ ...read(LS.settings, DEFAULTS), cap: CAP }), set: p => { const { cap, ...rest } = p; write(LS.settings, { ...read(LS.settings, DEFAULTS), ...rest }); } };

    // SET THIS to your deployed worker, e.g. https://paroxysm-ai.yourname.workers.dev (see worker/README.md)
    const WORKER_URL = "https://paroxysm-ai.fsysrblx.workers.dev";
    const base = WORKER_URL.replace(/\/$/, "");
    const chatUrl = () => base + "/v1/chat/completions";
    const modelsUrl = () => base + "/v1/models";
    const PROVIDER_LABELS = { duck: "DuckDuckGo", cloudflare: "Cloudflare", groq: "Groq", openrouter: "OpenRouter", gemini: "Google" };

    // shown until /v1/models loads, and the fallback if it fails; ids and provider match the worker
    const CURATED = [
        { id: "duck-gpt-6-luna", name: "GPT-6 Luna", provider: "duck", target: "gpt-6-luna", vision: false, thinks: false },
        { id: "duck-claude-haiku-5.5", name: "Claude Haiku 5.5", provider: "duck", target: "claude-haiku-5-5", vision: false, thinks: false },
        { id: "duck-gpt-5.4-mini", name: "GPT-5.4 Mini", provider: "duck", target: "gpt-5.4-mini", vision: false, thinks: false },
        { id: "duck-mistral-small", name: "Mistral Small", provider: "duck", target: "mistral-small-2603", vision: false, thinks: false },
        { id: "duck-gemma-4-31b", name: "Gemma 4 31B", provider: "duck", target: "tinfoil/gemma4-31b", vision: false, thinks: false },
        { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", provider: "gemini", vision: true, thinks: true },
        { id: "groq-gpt-oss-120b", name: "GPT-OSS 120B (Groq)", provider: "groq", vision: false, thinks: true },
        { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", provider: "gemini", vision: true, thinks: true },
        { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", provider: "gemini", vision: true, thinks: true },
        { id: "cf-llama-3.3-70b", name: "Llama 3.3 70B (Cloudflare)", provider: "cloudflare", vision: false, thinks: false },
        { id: "or-glm-5.3", name: "GLM 5.3 (OpenRouter)", provider: "openrouter", vision: false, thinks: true },
        { id: "groq-qwen-3.8-27b", name: "Qwen 3.8 27B (Groq)", provider: "groq", vision: false, thinks: true }
    ];
    const MODELS = CURATED.map(m => ({ ...m }));
    const modelById = id => MODELS.find(m => m.id === id);

    const modelListeners = new Set();
    const onModels = cb => { modelListeners.add(cb); return () => modelListeners.delete(cb); };

    // every model is keyless; resolve stays so the UI can treat all models as available
    const resolve = model => model ? { kind: "worker", key: "" } : null;
    function defaultModelId() {
        return (modelById(settings.get().model) ?? modelById(DEFAULT_MODEL) ?? MODELS[0]).id;
    }

    const bridge = () => { try { return (window.parent !== window ? window.parent.paroxysm : window.paroxysm) || null; } catch { return null; } };
    async function proxyFetch(url, init) {
        const b = bridge();
        if (!b?.fetch) throw new AIError("network", "The proxy isn't connected yet. Wait a moment and try again.");
        return b.fetch(url, init);
    }

    // usage: local counter that resets at midnight Pacific
    const dayKey = t => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(t);
    function nextReset(now = Date.now()) {
        const k = dayKey(now);
        let lo = now, hi = now + 26 * 3600e3;
        while (hi - lo > 60e3) { const mid = (lo + hi) / 2; if (dayKey(mid) === k) lo = mid; else hi = mid; }
        return hi;
    }
    const usage = {
        get() {
            const u = read(LS.usage, { day: "", capped: 0, chars: 0, images: 0 });
            const day = dayKey(Date.now());
            return u.day === day ? u : { day, capped: 0, chars: 0, images: 0 };
        },
        add(chars, images) {
            const u = usage.get();
            u.capped++; u.chars += chars; u.images += images;
            write(LS.usage, u);
        }
    };
    const capLeft = () => Math.max(0, CAP - usage.get().capped);

    // error kinds: quota key balance cap blocked network server bad
    class AIError extends Error { constructor(kind, message, status) { super(message); this.kind = kind; this.status = status; } }
    function httpError(status, text) {
        let msg = text;
        try { const j = JSON.parse(text); msg = j.error?.message ?? j.message ?? (typeof j.error === "string" ? j.error : text); } catch {}
        msg = String(msg || "HTTP " + status).slice(0, 300);
        if (status === 429) return new AIError("quota", msg, status);
        if (status === 402) return new AIError("balance", msg, status);
        if (status === 401 || status === 403 || (status === 400 && /api[ _-]?key/i.test(msg))) return new AIError("key", msg, status);
        return new AIError(status >= 500 ? "server" : "bad", msg, status);
    }

    // worker calls always go through the proxy bridge (CORS, and it works when workers.dev is blocked)
    async function post(url, headers, body, { signal }) {
        let res;
        try {
            res = await proxyFetch(url, { method: "POST", headers, body: JSON.stringify(body), signal });
        } catch (e) {
            if (e.name === "AbortError" || e instanceof AIError) throw e;
            throw new AIError("network", e.message || "Network error");
        }
        if (!res.ok) throw httpError(res.status, await res.text().catch(() => ""));
        return res;
    }

    // SSE: yields data of each event
    async function* sse(res, signal) {
        const reader = res.body.getReader();
        const onAbort = () => { try { reader.cancel(); } catch {} };
        signal?.addEventListener("abort", onAbort);
        const dec = new TextDecoder();
        let buf = "";
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buf = (buf + dec.decode(value, { stream: true })).replace(/\r\n/g, "\n");
                let at;
                while ((at = buf.indexOf("\n\n")) >= 0) {
                    const block = buf.slice(0, at);
                    buf = buf.slice(at + 2);
                    const data = block.split("\n").filter(l => l.startsWith("data:")).map(l => l.slice(5).replace(/^ /, "")).join("\n");
                    if (data) yield data;
                }
            }
            const tail = buf.split("\n").filter(l => l.startsWith("data:")).map(l => l.slice(5).replace(/^ /, "")).join("\n");
            if (tail) yield tail;
        } finally {
            signal?.removeEventListener("abort", onAbort);
            try { reader.cancel(); } catch {}
        }
    }

    // recent turns only; images only from latest few
    function historyOf(messages) {
        const clean = messages.filter(m => (m.role === "user" || m.content) && !m.error);
        const recent = clean.slice(-24);
        let imagesLeft = 3;
        const out = recent.slice().reverse().map(m => {
            if (m.role !== "user" || !m.images?.length) return { role: m.role, content: m.content, images: [] };
            const keep = imagesLeft > 0;
            if (keep) imagesLeft--;
            return { role: m.role, content: m.content, images: keep ? m.images : [], dropped: keep ? 0 : m.images.length };
        }).reverse();
        while (out.length && out[0].role !== "user") out.shift();
        return out;
    }
    const textOf = (m, model) => {
        let t = m.content || "";
        if (m.dropped || (m.images?.length && !model.vision)) t += (t ? "\n" : "") + "[an image was attached here]";
        return t || " ";
    };

    // OpenAI-compatible chat completions (the worker always answers in this format)
    async function openaiCall(ctx, url, headers) {
        const { model, history, system, on } = ctx;
        const messages = [];
        if (system) messages.push({ role: "system", content: system });
        for (const m of history) {
            if (m.role === "user" && model.vision && m.images.length) {
                messages.push({ role: "user", content: [{ type: "text", text: textOf(m, model) }, ...m.images.map(i => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.data}` } }))] });
            } else {
                messages.push({ role: m.role, content: textOf(m, model) });
            }
        }
        const res = await post(url, headers, { model: ctx.sendModel || model.id, messages, stream: true }, ctx);
        ctx.onUsed?.(res.headers.get("X-Model-Used"));
        on.started();
        if ((res.headers.get("content-type") || "").includes("application/json")) { // server ignored stream:true
            const j = await res.json();
            const msg = j.choices?.[0]?.message ?? {};
            const r = msg.reasoning_content ?? msg.reasoning;
            if (r) on.thought(r);
            if (msg.content) on.text(msg.content);
            return;
        }
        for await (const data of sse(res, ctx.signal)) {
            if (data === "[DONE]") break;
            let j;
            try { j = JSON.parse(data); } catch { continue; }
            if (j.error) throw httpError(j.error.code ?? 500, JSON.stringify(j));
            const d = j.choices?.[0]?.delta ?? {};
            const r = d.reasoning_content ?? d.reasoning;
            if (r) on.thought(r);
            if (d.content) on.text(d.content);
        }
    }

    // refresh the model list from the worker's /v1/models; the curated list stays if the fetch fails
    async function loadModels() {
        let data;
        try {
            const r = await proxyFetch(modelsUrl(), { method: "GET" });
            if (!r.ok) return;
            data = await r.json();
        } catch { return; }
        const list = (data?.data || []).filter(m => m && m.id);
        if (!list.length) return;
        const next = list.map(m => {
            const cur = CURATED.find(c => c.id === m.id);
            return {
                id: m.id,
                name: m.name || cur?.name || m.id,
                provider: m.provider || cur?.provider,
                target: m.target ?? cur?.target,
                vision: m.vision ?? cur?.vision ?? false,
                thinks: cur?.thinks ?? (m.provider !== "duck" && /gpt-oss|gemini/.test(m.id))
            };
        });
        MODELS.length = 0;
        MODELS.push(...next);
        modelListeners.forEach(fn => { try { fn(MODELS); } catch (e) { console.error(e); } });
    }
    // proxy may not be ready at load; keep trying for a while
    (function tryLoad(n) {
        if (bridge()?.fetch) { loadModels().catch(e => console.warn("[paroxysm] AI model list unavailable:", e.message)); return; }
        if (n > 0) setTimeout(() => tryLoad(n - 1), 2000);
    })(12);

    const SYSTEM = "You are a helpful assistant inside paroxysm. Answer clearly and concisely, in the language the user writes in. Use markdown when it helps (lists, tables, fenced code blocks). If you are unsure, say so.";
    const systemPrompt = () => {
        const extra = String(settings.get().instructions || "").trim();
        return extra ? SYSTEM + "\n\nThe user's own instructions:\n" + extra.slice(0, 1500) : SYSTEM;
    };

    // duck.ai via goose.ai on our server; its anti-bot check measures page layout so it runs here in an opaque data: frame with no access to our storage
    const duckUrl = path => base + "/duck/" + path;
    const DUCK_FALLBACK = "cf-llama-3.3-70b";
    let duckNext = null, duckInfo = null;
    // check expects to be top window so frame stands in as its own top
    const DUCK_SOLVER = `<!doctype html><body><script>
const own = new Set(["top", "parent", "self", "window", "frames"]);
const win = new Proxy(window, { get(t, k) { if (own.has(k)) return win; const v = Reflect.get(t, k); return typeof v === "function" && /^[a-z]/.test(String(k)) ? v.bind(t) : v; } });
addEventListener("message", async e => {
    try { parent.postMessage({ ok: await new Function("window", "return (async () => { const __r = await (" + atob(e.data) + "); return __r; })()")(win) }, "*"); }
    catch (err) { parent.postMessage({ err: String(err) }, "*"); }
}, { once: true });
<\/script></body>`;
    // fresh frame per check: checks leave state behind that breaks the next one
    async function duckSolve(b64) {
        const frame = document.createElement("iframe");
        frame.setAttribute("aria-hidden", "true");
        frame.tabIndex = -1;
        frame.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
        frame.src = "data:text/html," + encodeURIComponent(DUCK_SOLVER);
        let onMsg;
        try {
            const loaded = new Promise(r => frame.addEventListener("load", r, { once: true }));
            document.body.append(frame);
            await loaded;
            const d = await new Promise((resolve, reject) => {
                onMsg = e => { if (e.source === frame.contentWindow) resolve(e.data); };
                addEventListener("message", onMsg);
                frame.contentWindow.postMessage(b64, "*");
                setTimeout(() => reject(new AIError("server", "duck.ai's check took too long.")), 15000);
            });
            if (!d?.ok?.client_hashes) throw new AIError("server", "duck.ai's check failed: " + (d?.err || "no answer"));
            return d.ok;
        } finally {
            removeEventListener("message", onMsg);
            frame.remove();
        }
    }
    const sha64 = async text => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))));
    // same finishing steps as goose's own client (src/lib/vqd.ts)
    async function duckHash(b64) {
        const r = await duckSolve(b64);
        r.client_hashes[0] = duckInfo.ua;
        r.client_hashes = await Promise.all(r.client_hashes.map(h => sha64(String(h))));
        Object.assign(r.meta, { origin: "https://duck.ai", stack: duckInfo.feVersion, duration: 5 + Math.floor(Math.random() * 35) });
        return btoa(JSON.stringify(r));
    }
    const decodes = b64 => { try { return atob(b64); } catch { return ""; } };
    // checks that look for duck.ai's own page always fail elsewhere so those get skipped
    async function duckChallenge(signal) {
        for (let i = 0; i < 4; i++) {
            let b64 = duckNext;
            duckNext = null;
            if (!b64 || !duckInfo) {
                const res = await proxyFetch(duckUrl("vqd"), { method: "GET", signal });
                if (!res.ok) throw httpError(res.status, await res.text().catch(() => ""));
                const j = await res.json();
                duckInfo = { ua: j.ua, feVersion: j.feVersion };
                b64 = j.challengeB64;
            }
            const js = decodes(b64);
            if (js && !js.includes("__DDG_FE_CHAT_HASH__")) return b64;
        }
        throw new AIError("server", "duck.ai kept sending a check paroxysm can't pass.");
    }
    async function duckCall(model, history, system, opts, on) {
        const messages = history.map(m => ({ role: m.role, content: textOf(m, model) }));
        // duck.ai has no system role so instructions ride along on first message
        messages[0] = { role: "user", content: system + "\n\n" + messages[0].content };
        for (let tries = 0; ; tries++) {
            const vqdHash = await duckHash(await duckChallenge(opts.signal));
            const res = await post(duckUrl("chat"), { "Content-Type": "application/json" }, { model: model.target, messages, vqdHash }, opts);
            on.started();
            let err = null, wrote = false;
            for await (const data of sse(res, opts.signal)) {
                if (data === "[DONE]") break;
                let j;
                try { j = JSON.parse(data); } catch { continue; }
                if (j.message) { wrote = true; on.text(j.message); }
                if (j.nextVqdRaw) duckNext = j.nextVqdRaw;
                if (j.error) err = String(j.error);
            }
            if (!err) return;
            if (!wrote && tries < 1 && /418|ERR_CHALLENGE/.test(err)) continue;
            throw new AIError(/429|RATE_LIMIT/.test(err) ? "quota" : "server", err.slice(0, 300));
        }
    }

    // one request to the worker, which routes by model id and falls back to Cloudflare if a provider fails
    async function attempt(model, opts) {
        const history = historyOf(opts.messages);
        const last = opts.messages.at(-1);
        const chars = (last?.content || "").length, images = last?.images?.length || 0;
        const t0 = performance.now();
        let text = "", thought = "", firstText = 0, counted = false, used = null;
        const bump = () => { if (!counted) { counted = true; if (!opts.dry) usage.add(chars, images); } };
        const on = {
            started: () => {},
            thought: s => { bump(); thought += s; opts.onThought?.(thought); },
            text: s => { bump(); if (!text) firstText = performance.now(); text += s; opts.onText?.(text); }
        };
        const viaWorker = (m, id) => openaiCall({ model: m, sendModel: id, history, system: systemPrompt(), signal: opts.signal, on, onUsed: v => { if (v) used = v; } }, chatUrl(), { "Content-Type": "application/json" });
        if (model.provider !== "duck") await viaWorker(model, model.id);
        else {
            try {
                await duckCall(model, history, systemPrompt(), opts, on);
                used = model.name;
            } catch (e) {
                // like the worker's own fallback: answer from Cloudflare when duck.ai is busy or down
                if (e.name === "AbortError" || text || thought) throw e;
                console.warn("[paroxysm] duck.ai failed, answering with Cloudflare:", e.message);
                await viaWorker(modelById(DUCK_FALLBACK) ?? { id: DUCK_FALLBACK, vision: false }, DUCK_FALLBACK);
            }
        }
        if (!text && !thought) throw new AIError("bad", "The model sent back an empty answer.");
        return { text, thought, thoughtMs: thought ? Math.round((firstText || performance.now()) - t0) : 0, model, kind: "worker", used };
    }

    // soft client-side pace: keep this browser within ~15 requests/minute (one model's free RPM) so we self-limit before a provider 429s.
    // only limits this tab, not everyone sharing the worker, so the server-side fallback still backs it up.
    const PACE_MAX = 15, PACE_WINDOW = 60000, paceLog = [];
    async function pace(signal, onPace) {
        while (paceLog.length && Date.now() - paceLog[0] >= PACE_WINDOW) paceLog.shift();
        if (paceLog.length >= PACE_MAX) {
            const wait = PACE_WINDOW - (Date.now() - paceLog[0]) + 50;
            onPace?.(wait);
            await new Promise((resolve, reject) => {
                const t = setTimeout(resolve, wait);
                signal?.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
            });
            return pace(signal, onPace);
        }
        paceLog.push(Date.now());
    }

    // public entry: applies the daily cap and pace, then sends the request to the worker
    async function run(opts) {
        const model = modelById(opts.modelId) ?? MODELS[0];
        if (capLeft() <= 0) throw new AIError("cap", `You've used your ${CAP} messages for today.`);
        if (!opts.dry) await pace(opts.signal, opts.onPace);
        return attempt(model, opts);
    }

    async function prepareImage(file) {
        if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) throw new Error("That file isn't a supported image (PNG, JPEG, WebP or GIF).");
        const bmp = await createImageBitmap(file);
        const scale = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        const g = canvas.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, w, h);
        g.drawImage(bmp, 0, 0, w, h);
        bmp.close?.();
        const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.85));
        const data = await new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result).split(",")[1]);
            fr.onerror = () => reject(fr.error);
            fr.readAsDataURL(blob);
        });
        return { mime: "image/jpeg", data, w, h };
    }

    // chats in IndexedDB (images too big for localStorage)
    let dbp = null;
    const idb = () => dbp ??= new Promise((resolve, reject) => {
        const r = indexedDB.open("paroxysm-ai", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("chats", { keyPath: "id" });
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
    });
    const tx = async (mode, fn) => {
        const db = await idb();
        return new Promise((resolve, reject) => {
            const t = db.transaction("chats", mode);
            const req = fn(t.objectStore("chats"));
            t.oncomplete = () => resolve(req?.result);
            t.onerror = t.onabort = () => reject(t.error);
        });
    };
    const store = {
        put: chat => tx("readwrite", s => s.put(chat)),
        get: id => tx("readonly", s => s.get(id)),
        delete: id => tx("readwrite", s => s.delete(id)),
        clear: () => tx("readwrite", s => s.clear()),
        // light entry per chat (no images); text lowercased for search
        async index() {
            const db = await idb();
            return new Promise((resolve, reject) => {
                const out = [];
                const req = db.transaction("chats").objectStore("chats").openCursor();
                req.onsuccess = () => {
                    const c = req.result;
                    if (!c) return resolve(out);
                    const v = c.value;
                    out.push({ id: v.id, title: v.title, created: v.created, updated: v.updated, pinned: !!v.pinned, text: (v.title + " " + v.messages.map(m => m.content).join(" ")).toLowerCase() });
                    c.continue();
                };
                req.onerror = () => reject(req.error);
            });
        }
    };

    const titleFrom = text => {
        const t = String(text).replace(/```[\s\S]*?```/g, " ").replace(/[#*_`>\[\]()]/g, "").replace(/\s+/g, " ").trim();
        if (!t) return "New chat";
        const cut = t.length > 48 ? t.slice(0, 48).replace(/\s+\S*$/, "") + "…" : t;
        return cut.charAt(0).toUpperCase() + cut.slice(1);
    };

    // markdown to HTML (all escaped; only own tags come out)
    const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    const esc = s => String(s).replace(/[&<>"']/g, c => ESC[c]);

    // LaTeX to MathML for common subset; unknown commands show as themselves
    const GREEK = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵ", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", varpi: "ϖ", rho: "ρ", varrho: "ϱ", sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "ϕ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω" };
    const OPS = { times: "×", cdot: "⋅", div: "÷", pm: "±", mp: "∓", ast: "∗", star: "⋆", circ: "∘", bullet: "•", oplus: "⊕", otimes: "⊗", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", equiv: "≡", sim: "∼", simeq: "≃", cong: "≅", propto: "∝", ll: "≪", gg: "≫", perp: "⊥", parallel: "∥", mid: "∣", in: "∈", notin: "∉", ni: "∋", subset: "⊂", supset: "⊃", subseteq: "⊆", supseteq: "⊇", cup: "∪", cap: "∩", setminus: "∖", land: "∧", wedge: "∧", lor: "∨", vee: "∨", to: "→", rightarrow: "→", leftarrow: "←", gets: "←", leftrightarrow: "↔", Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", longrightarrow: "⟶", longleftarrow: "⟵", longleftrightarrow: "⟷", Longrightarrow: "⟹", Longleftarrow: "⟸", Longleftrightarrow: "⟺", implies: "⟹", impliedby: "⟸", iff: "⟺", mapsto: "↦", longmapsto: "⟼", rightleftharpoons: "⇌", leftrightharpoons: "⇋", uparrow: "↑", downarrow: "↓", updownarrow: "↕", nearrow: "↗", searrow: "↘", therefore: "∴", because: "∵", cdotp: "⋅", colon: ":", lt: "<", gt: ">" };
    const ORD = { infty: "∞", partial: "∂", nabla: "∇", hbar: "ℏ", ell: "ℓ", emptyset: "∅", varnothing: "∅", angle: "∠", degree: "°", aleph: "ℵ", Re: "ℜ", Im: "ℑ", prime: "′", forall: "∀", exists: "∃", neg: "¬", lnot: "¬", ldots: "…", dots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱", triangle: "△", square: "□", checkmark: "✓", imath: "ı", jmath: "ȷ", wp: "℘", top: "⊤", bot: "⊥" };
    const BIGOPS = { sum: "∑", prod: "∏", coprod: "∐", int: "∫", iint: "∬", iiint: "∭", oint: "∮", bigcup: "⋃", bigcap: "⋂", bigoplus: "⨁", bigotimes: "⨂", bigvee: "⋁", bigwedge: "⋀" };
    const LIMITS = new Set(["sum", "prod", "coprod", "bigcup", "bigcap", "bigoplus", "bigotimes", "bigvee", "bigwedge", "lim", "limsup", "liminf", "max", "min", "sup", "inf", "det", "gcd", "Pr"]);
    const FUNCS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "coth", "log", "ln", "lg", "exp", "lim", "limsup", "liminf", "max", "min", "sup", "inf", "det", "gcd", "deg", "dim", "ker", "arg", "hom", "Pr", "mod"]);
    const DELIMS = { "{": "{", "}": "}", "|": "‖", lbrace: "{", rbrace: "}", langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", vert: "|", Vert: "‖", lvert: "|", rvert: "|", lVert: "‖", rVert: "‖", lbrack: "[", rbrack: "]" };
    const ESCAPED = { "%": "%", "&": "&", "$": "$", "#": "#", "_": "_" };
    const SPACES = { ",": ".1667", ":": ".2222", ">": ".2222", ";": ".2778", "!": "-.1667", " ": ".25", quad: "1", qquad: "2", enspace: ".5", thinspace: ".1667", medspace: ".2222", thickspace: ".2778", negthinspace: "-.1667" };
    const ACCENTS = { vec: "→", hat: "^", widehat: "^", bar: "¯", overline: "¯", tilde: "~", widetilde: "~", dot: "˙", ddot: "¨", dddot: "⃛", overrightarrow: "→", overleftarrow: "←", overleftrightarrow: "↔", check: "ˇ", breve: "˘", acute: "´", grave: "`", mathring: "˚" };
    const IGNORE = new Set(["displaystyle", "textstyle", "scriptstyle", "scriptscriptstyle", "limits", "nolimits", "mathstrut", "relax", "nonumber", "notag", "allowbreak", "hfill", "strut", "left.", "protect", "bigstrut"]);
    const TEXTLIKE = new Set(["text", "textrm", "textbf", "textit", "textsf", "texttt", "mbox", "operatorname", "mathrm", "mathbf", "mathit", "mathsf", "mathtt", "mathbb", "mathcal", "mathscr", "mathfrak", "boldsymbol", "bm", "ce", "pu"]);
    const BIG = new Set(["big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr", "Biggl", "Biggr", "bigm", "Bigm"]);
    const ENV_FENCE = { pmatrix: ["(", ")"], bmatrix: ["[", "]"], Bmatrix: ["{", "}"], vmatrix: ["|", "|"], Vmatrix: ["‖", "‖"], cases: ["{", ""], dcases: ["{", ""] };
    const ENV_ALIGNED = /^(aligned|align\*?|alignat\*?|split|eqnarray\*?|gather\*?|gathered|multline\*?|flalign\*?)$/;

    function styled(s, up, low, digit, special = {}) {
        return [...s].map(ch => {
            if (special[ch]) return special[ch];
            const c = ch.codePointAt(0);
            if (c >= 65 && c <= 90) return String.fromCodePoint(up + c - 65);
            if (c >= 97 && c <= 122) return String.fromCodePoint(low + c - 97);
            if (digit && c >= 48 && c <= 57) return String.fromCodePoint(digit + c - 48);
            return ch;
        }).join("");
    }
    const bold = s => styled(s, 0x1D400, 0x1D41A, 0x1D7CE);
    const blackboard = s => styled(s, 0x1D538, 0x1D552, 0x1D7D8, { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" });
    const script = s => styled(s, 0x1D49C, 0x1D4B6, 0, { B: "ℬ", E: "ℰ", F: "ℱ", H: "ℋ", I: "ℐ", L: "ℒ", M: "ℳ", R: "ℛ", e: "ℯ", g: "ℊ", o: "ℴ" });

    function braced(s, i) { // s[i] is "{": text up to matching "}"
        let depth = 0;
        for (let j = i; j < s.length; j++) {
            const c = s[j];
            if (c === "\\") { j++; continue; }
            if (c === "{") depth++;
            else if (c === "}" && !--depth) return [s.slice(i + 1, j), j + 1];
        }
        return [s.slice(i + 1), s.length];
    }

    function tokenize(s) {
        const out = [], CMD = /\\([A-Za-z]+|[\s\S])/y, NUM = /\d+(?:\.\d+)?/y;
        let i = 0;
        while (i < s.length) {
            const c = s[i];
            if (c === "\\") {
                CMD.lastIndex = i;
                const m = CMD.exec(s);
                const name = m[1];
                i += m[0].length;
                if (/^[A-Za-z]/.test(name)) while (/\s/.test(s[i] ?? "")) i++;
                if (name === "begin" || name === "end") {
                    if (s[i] === "{") { const [inner, next] = braced(s, i); out.push({ t: name, v: inner.trim() }); i = next; }
                    continue;
                }
                if (TEXTLIKE.has(name)) {
                    let raw = "";
                    if (s[i] === "{") { const [inner, next] = braced(s, i); raw = inner; i = next; }
                    else if (i < s.length) raw = s[i++];
                    out.push({ t: "cmd", v: name, raw });
                    continue;
                }
                out.push({ t: "cmd", v: name });
            } else if (c === "{" || c === "}" || c === "^" || c === "_" || c === "&") {
                out.push({ t: c }); i++;
            } else if (/\s/.test(c)) {
                i++;
            } else if (/\d/.test(c)) {
                NUM.lastIndex = i;
                const m = NUM.exec(s);
                out.push({ t: "num", v: m[0] }); i += m[0].length;
            } else if (/[A-Za-z]/.test(c)) {
                out.push({ t: "id", v: c }); i++;
            } else {
                out.push({ t: "op", v: c }); i++;
            }
        }
        return out;
    }

    // simple \ce{...}: formulas charges arrows state symbols
    function ceToTex(s) {
        const ARROWS = { "<->": "\\leftrightarrow ", "<=>": "\\rightleftharpoons ", "->": "\\longrightarrow ", "<-": "\\longleftarrow ", "=>": "\\Rightarrow " };
        let out = "", i = 0, afterElement = false, m;
        while (i < s.length) {
            const rest = s.slice(i);
            if ((m = /^(<->|<=>|->|<-|=>)/.exec(rest))) { out += " " + ARROWS[m[1]] + " "; afterElement = false; }
            else if ((m = /^\((s|l|g|aq)\)/.exec(rest))) { out += `\\mathrm{(${m[1]})}`; afterElement = false; }
            else if ((m = /^[A-Z][a-z]?/.exec(rest))) { out += `\\mathrm{${m[0]}}`; afterElement = true; }
            else if ((m = /^\d+/.exec(rest))) { out += afterElement ? `_{${m[0]}}` : m[0]; afterElement = false; }
            else if ((m = /^\^\{?([\d+-]*[+-]|[\d+-]+)\}?/.exec(rest))) { out += `^{${m[1].replace(/-/g, "−")}}`; afterElement = false; }
            else if ((m = /^\)/.exec(rest))) { out += ")"; afterElement = true; }
            else { m = [rest[0]]; out += rest[0]; afterElement = false; }
            i += m[0].length;
        }
        return out;
    }

    function textLike(name, raw) {
        raw = raw.replace(/\\([A-Za-z]+)/g, (m, n) => GREEK[n] ?? (/^(,|;|:|!|quad|qquad)$/.test(n) ? " " : ""))
            .replace(/\\([ ,;:!])/g, " ").replace(/\\([_%&$#{}])/g, "$1").replace(/[{}]/g, "").replace(/~/g, " ");
        const text = esc(raw).replace(/ /g, "&#160;");
        switch (name) {
            case "mathrm": case "operatorname": return `<mi mathvariant="normal">${esc(raw)}</mi>`;
            case "mathbf": case "boldsymbol": case "bm": return `<mi>${esc(bold(raw))}</mi>`;
            case "mathbb": return `<mi>${esc(blackboard(raw))}</mi>`;
            case "mathcal": case "mathscr": return `<mi>${esc(script(raw))}</mi>`;
            case "mathit": case "mathsf": case "mathtt": case "mathfrak": return `<mi>${esc(raw)}</mi>`;
            case "textbf": return `<mtext style="font-weight:700">${text}</mtext>`;
            case "textit": return `<mtext style="font-style:italic">${text}</mtext>`;
            case "texttt": return `<mtext style="font-family:monospace">${text}</mtext>`;
            default: return `<mtext>${text}</mtext>`;
        }
    }

    function latexToMathML(tex, display) {
        const toks = tokenize(tex);
        let p = 0;
        const mspace = w => `<mspace width="${w}em"></mspace>`;
        const mo = (v, extra = "") => `<mo${extra}>${esc(v)}</mo>`;
        const EMPTY = "<mrow></mrow>";

        function seq(stop) {
            const nodes = [];
            while (p < toks.length && !stop(toks[p])) {
                if (toks[p].t === "cmd" && toks[p].v === "over") { // {a \over b}
                    p++;
                    const den = seq(stop);
                    return `<mfrac><mrow>${nodes.join("")}</mrow><mrow>${den}</mrow></mfrac>`;
                }
                const a = atom();
                if (a) nodes.push(scripts(a));
            }
            return nodes.join("");
        }

        function arg() { // one braced group or one token
            const t = toks[p];
            if (!t || t.t === "}" || t.t === "&" || t.t === "^" || t.t === "_") return EMPTY;
            if (t.t === "{") { p++; const inner = seq(x => x.t === "}"); p++; return `<mrow>${inner}</mrow>`; }
            if (t.t === "num" && t.v.length > 1 && !t.v.includes(".")) { toks[p] = { t: "num", v: t.v.slice(1) }; return `<mn>${t.v[0]}</mn>`; }
            return atom()?.ml ?? EMPTY;
        }
        const optArg = () => { // optional [ ... ]
            if (toks[p]?.t !== "op" || toks[p].v !== "[") return null;
            p++;
            const inner = seq(x => x.t === "op" && x.v === "]");
            p++;
            return `<mrow>${inner}</mrow>`;
        };
        function delimiter() {
            const t = toks[p++];
            if (!t) return "";
            if (t.t === "op") return t.v;
            if (t.t === "cmd") return DELIMS[t.v] ?? OPS[t.v] ?? "";
            if (t.t === "id" || t.t === "num") return t.v;
            return "";
        }
        const fence = (d, open) => d && d !== "." ? mo(d, ' stretchy="true"') : "";

        function scripts(a) {
            let sub = null;
            const sup = [];
            for (;;) {
                const t = toks[p];
                if (t?.t === "^") { p++; sup.push(arg()); }
                else if (t?.t === "_") { p++; sub = arg(); }
                else if (t?.t === "op" && t.v === "'") { p++; sup.push("<mo>\u2032</mo>"); }
                else break;
            }
            const up = !sup.length ? null : sup.length === 1 ? sup[0] : `<mrow>${sup.join("")}</mrow>`;
            if (sub == null && up == null) return a.ml;
            const base = a.ml;
            if (a.limits) return sub != null && up != null ? `<munderover>${base}${sub}${up}</munderover>` : sub != null ? `<munder>${base}${sub}</munder>` : `<mover>${base}${up}</mover>`;
            return sub != null && up != null ? `<msubsup>${base}${sub}${up}</msubsup>` : sub != null ? `<msub>${base}${sub}</msub>` : `<msup>${base}${up}</msup>`;
        }

        function table(rows, cls) {
            return `<mtable${cls ? ` class="${cls}"` : ""}>${rows.map(r => `<mtr>${r.map(c => `<mtd>${c}</mtd>`).join("")}</mtr>`).join("")}</mtable>`;
        }
        function environment(name) {
            const base = name.replace(/\*$/, "");
            if (base === "array" && toks[p]?.t === "{") { p++; seq(x => x.t === "}"); p++; }
            const rows = [];
            let row = [];
            while (p < toks.length && toks[p].t !== "end") {
                row.push(seq(x => x.t === "&" || x.t === "end" || (x.t === "cmd" && x.v === "\\")));
                const t = toks[p];
                if (t?.t === "&") { p++; continue; }
                if (t?.t === "cmd" && t.v === "\\") { p++; rows.push(row); row = []; }
            }
            if (row.length) rows.push(row);
            if (toks[p]?.t === "end") p++;
            const cls = ENV_ALIGNED.test(name) ? "m-aligned" : base === "cases" || base === "dcases" ? "m-cases" : "";
            const t = table(rows, cls);
            const f = ENV_FENCE[base];
            if (f) return { ml: `<mrow>${mo(f[0], ' stretchy="true"')}${t}${f[1] ? mo(f[1], ' stretchy="true"') : ""}</mrow>` };
            return { ml: t };
        }

        function command(t) {
            const n = t.v;
            if (TEXTLIKE.has(n)) {
                if (n === "ce") return { ml: `<mrow>${latexToMathML.inner(ceToTex(t.raw ?? ""))}</mrow>` };
                if (n === "pu") return { ml: `<mtext>${esc(t.raw ?? "").replace(/ /g, "&#160;")}</mtext>` };
                return { ml: textLike(n, t.raw ?? "") };
            }
            if (GREEK[n]) return { ml: `<mi>${GREEK[n]}</mi>` };
            if (n in BIGOPS) return { ml: `<mo largeop="true">${BIGOPS[n]}</mo>`, limits: LIMITS.has(n) };
            if (FUNCS.has(n)) return { ml: `<mi>${n}</mi>`, limits: LIMITS.has(n) };
            if (n in OPS) return { ml: mo(OPS[n]) };
            if (n in ORD) return { ml: `<mi mathvariant="normal">${ORD[n]}</mi>` };
            if (n in DELIMS) return { ml: mo(DELIMS[n], ' stretchy="false"') };
            if (n in ESCAPED) return { ml: `<mtext>${esc(ESCAPED[n])}</mtext>` };
            if (n in SPACES) return { ml: mspace(SPACES[n]) };
            if (n in ACCENTS) return { ml: `<mover accent="true">${arg()}${mo(ACCENTS[n])}</mover>` };
            if (IGNORE.has(n)) return null;
            if (BIG.has(n)) return { ml: mo(delimiter(), ' stretchy="false"') };
            switch (n) {
                case "frac": case "dfrac": case "tfrac": case "cfrac": { const a = arg(), b = arg(); return { ml: `<mfrac>${a}${b}</mfrac>` }; }
                case "binom": case "dbinom": case "tbinom": { const a = arg(), b = arg(); return { ml: `<mrow>${mo("(", ' stretchy="true"')}<mfrac linethickness="0">${a}${b}</mfrac>${mo(")", ' stretchy="true"')}</mrow>` }; }
                case "sqrt": { const idx = optArg(); const a = arg(); return { ml: idx ? `<mroot>${a}${idx}</mroot>` : `<msqrt>${a}</msqrt>` }; }
                case "left": { const open = delimiter(); const inner = seq(x => x.t === "cmd" && x.v === "right"); p++; const close = delimiter(); return { ml: `<mrow>${fence(open)}${inner}${fence(close)}</mrow>` }; }
                case "right": return null;
                case "middle": return { ml: mo(delimiter(), ' stretchy="true"') };
                case "underline": return { ml: `<munder accent="true">${arg()}${mo("_")}</munder>` };
                case "xrightarrow": case "xleftarrow": case "xlongequal": case "xRightarrow": {
                    const arrow = { xrightarrow: "⟶", xleftarrow: "⟵", xlongequal: "═", xRightarrow: "⟹" }[n];
                    const below = optArg(), above = arg();
                    return { ml: below ? `<munderover>${mo(arrow)}${below}${above}</munderover>` : `<mover>${mo(arrow)}${above}</mover>` };
                }
                case "overset": case "stackrel": { const a = arg(), b = arg(); return { ml: `<mover>${b}${a}</mover>` }; }
                case "underset": { const a = arg(), b = arg(); return { ml: `<munder>${b}${a}</munder>` }; }
                case "boxed": return { ml: `<mrow style="border:1px solid currentColor;padding:.2em .35em">${arg()}</mrow>` };
                case "cancel": case "bcancel": case "xcancel": case "sout": case "mathop": case "mathrel": case "mathbin": case "mathord": case "mathpunct": case "mathclose": case "mathopen": case "substack": return { ml: arg() };
                case "pmod": return { ml: `<mrow><mo>(</mo><mi>mod</mi>${mspace(".25")}${arg()}<mo>)</mo></mrow>` };
                case "bmod": return { ml: `<mo>mod</mo>` };
                case "color": arg(); return null;
                case "textcolor": case "colorbox": arg(); return { ml: arg() };
                case "label": case "tag": case "phantom": case "hphantom": case "vphantom": case "hspace": case "vspace": case "rule": arg(); return null;
                case "\\": case "cr": return null;
                case "not": return { ml: mo("\u0338") };
                default: return { ml: `<mtext>${esc("\\" + n)}</mtext>` };
            }
        }

        function atom() {
            const t = toks[p++];
            switch (t.t) {
                case "{": { const inner = seq(x => x.t === "}"); p++; return { ml: `<mrow>${inner}</mrow>` }; }
                case "^": case "_": p--; return { ml: EMPTY }; // script with no base as in {}^{14}C
                case "}": case "&": case "end": return null;
                case "begin": return environment(t.v);
                case "num": return { ml: `<mn>${t.v}</mn>` };
                case "id": return { ml: `<mi>${t.v}</mi>` };
                case "cmd": return command(t);
                default: {
                    const v = t.v;
                    if (v === "-") return { ml: mo("−") };
                    if (v === "*") return { ml: mo("∗") };
                    if (v === "~") return { ml: mspace(".25") };
                    if ("()[]|".includes(v)) return { ml: mo(v, ' stretchy="false"') };
                    return { ml: mo(v) };
                }
            }
        }

        const inner = seq(() => false);
        return display ? `<math display="block" class="tex" data-nomask>${inner}</math>` : `<math class="tex" data-nomask>${inner}</math>`;
    }
    latexToMathML.inner = tex => latexToMathML(tex, false).replace(/^<math[^>]*>|<\/math>$/g, "");

    function mathHtml(entry) {
        try {
            return latexToMathML(entry.tex, entry.display);
        } catch (e) {
            return `<code class="math-raw">${esc(entry.tex)}</code>`;
        }
    }

    // pull math out before markdown (it would eat underscores); code untouched
    function extractMath(src, store) {
        const re = new RegExp([
            "(?<fence>(?:^|\\n)(?:`{3}|~{3})[\\s\\S]*?(?:\\n(?:`{3}|~{3})[^\\n]*|$))",
            "(?<code>`[^`\\n]*`)",
            "\\\\\\[(?<d1>[\\s\\S]+?)\\\\\\]",
            "\\$\\$(?<d2>[\\s\\S]+?)\\$\\$",
            "(?<env>\\\\begin\\{(?<envname>(?:aligned|align|alignat|gather|equation|split|multline|eqnarray|flalign|cases|[pbBvV]?matrix|array)\\*?)\\}[\\s\\S]*?\\\\end\\{\\k<envname>\\})",
            "\\\\\\((?<i1>[\\s\\S]+?)\\\\\\)",
            "\\$(?![\\s$])(?<i2>(?:\\\\[\\s\\S]|[^$\\\\\\n])+?)(?<![\\s\\\\])\\$(?!\\d)"
        ].join("|"), "g");
        return src.replace(re, (m, ...rest) => {
            const g = rest.at(-1);
            if (g.fence !== undefined || g.code !== undefined) return m;
            const display = g.d1 !== undefined || g.d2 !== undefined || g.env !== undefined;
            store.push({ tex: String(g.d1 ?? g.d2 ?? g.env ?? g.i1 ?? g.i2).trim(), display });
            return `\u0001${store.length - 1}\u0002`;
        });
    }
    let mathStore = null;

    function inline(s) {
        const codes = [];
        s = s.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return "\u0000" + (codes.length - 1) + "\u0000"; });
        s = esc(s);
        s = s.replace(/\*\*([^*\n]+?)\*\*|__([^_\n]+?)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`);
        s = s.replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?!\w)/g, "$1<em>$2</em>");
        s = s.replace(/(^|[^_\w])_([^_\s][^_\n]*?)_(?!\w)/g, "$1<em>$2</em>");
        s = s.replace(/~~([^~\n]+?)~~/g, "<del>$1</del>");
        s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a href="${u}" data-ext>${t}</a>`);
        s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, (_, p, u) => `${p}<a href="${u}" data-ext>${u}</a>`);
        s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
        return s.replace(/\u0001(\d+)\u0002/g, (_, i) => mathStore?.[i] ? mathHtml(mathStore[i]) : "");
    }

    const KEYWORDS = "abstract|and|as|async|await|break|case|catch|class|const|continue|def|default|del|do|elif|else|enum|except|export|extends|false|final|finally|fn|for|from|func|function|if|implements|import|in|interface|is|lambda|let|loop|match|mod|new|nil|none|not|null|of|or|package|pass|private|protected|pub|public|raise|return|self|static|struct|super|switch|then|this|throw|true|try|type|typeof|use|using|var|void|while|with|yield|int|float|str|string|bool|boolean|char|double|long|print|println|echo|fi|done|namespace|template";
    function highlight(code, lang) {
        const hash = /^(py|python|sh|bash|shell|zsh|yaml|yml|toml|ruby|rb|r|perl|ini|dockerfile|makefile|powershell|ps1)$/i.test(lang);
        const slash = !/^(py|python|sh|bash|shell|zsh|yaml|yml|toml|ini|text|txt|plain|md|markdown|output)$/i.test(lang);
        const comments = [hash ? "#[^\\n]*" : "", slash ? "//[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$)" : ""].filter(Boolean).join("|") || "(?!)";
        const re = new RegExp(`(${comments})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|\\b(\\d[\\d_.]*)\\b|\\b(${KEYWORDS})\\b`, "gi");
        let out = "", last = 0, m;
        while ((m = re.exec(code))) {
            out += esc(code.slice(last, m.index));
            const cls = m[1] != null ? "c" : m[2] != null ? "s" : m[3] != null ? "n" : "k";
            out += `<span class="tk-${cls}">${esc(m[0])}</span>`;
            last = m.index + m[0].length;
            if (!m[0]) re.lastIndex++;
        }
        return out + esc(code.slice(last));
    }
    const codeBlock = (code, lang) =>
        `<div class="code" data-nomask><div class="code-head"><span>${esc(lang || "code")}</span><button type="button" class="code-copy" data-copy>Copy</button></div><pre><code>${highlight(code, lang || "")}</code></pre></div>`;

    const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
    function buildList(items, pos, indent) {
        const ordered = items[pos].ordered;
        let html = "";
        while (pos < items.length && items[pos].indent >= indent) {
            const it = items[pos++];
            let inner = inline(it.text);
            if (pos < items.length && items[pos].indent > it.indent) { const r = buildList(items, pos, items[pos].indent); inner += r.html; pos = r.pos; }
            html += `<li>${inner}</li>`;
        }
        return { html: `<${ordered ? "ol" : "ul"}>${html}</${ordered ? "ol" : "ul"}>`, pos };
    }

    function render(src) {
        const top = mathStore === null;
        if (top) {
            mathStore = [];
            src = extractMath(String(src ?? "").replace(/[\u0000-\u0002]/g, "").replace(/\r\n?/g, "\n"), mathStore);
        }
        try { return renderBlocks(String(src ?? "")); } finally { if (top) mathStore = null; }
    }

    function renderBlocks(src) {
        const lines = src.replace(/\r\n?/g, "\n").split("\n");
        const out = [], n = lines.length;
        const blank = l => !l.trim();
        const cells = l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
        const sep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
        let i = 0, m;
        while (i < n) {
            const l = lines[i];
            if (blank(l)) { i++; continue; }
            if ((m = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/.exec(l))) {
                const close = new RegExp("^\\s{0,3}" + (m[1][0] === "`" ? "`" : "~") + "{" + m[1].length + ",}\\s*$");
                const body = [];
                i++;
                while (i < n && !close.test(lines[i])) body.push(lines[i++]);
                i++;
                out.push(codeBlock(body.join("\n"), m[2]));
                continue;
            }
            if ((m = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(l))) { const h = m[1].length + 1; out.push(`<h${h}>${inline(m[2])}</h${h}>`); i++; continue; }
            if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push("<hr>"); i++; continue; }
            if (/^\s*>/.test(l)) {
                const q = [];
                while (i < n && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ""));
                out.push(`<blockquote>${render(q.join("\n"))}</blockquote>`);
                continue;
            }
            if (l.includes("|") && i + 1 < n && sep(lines[i + 1])) {
                const head = cells(l), rows = [];
                i += 2;
                while (i < n && lines[i].includes("|") && !blank(lines[i])) rows.push(cells(lines[i++]));
                out.push(`<div class="tbl"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
                continue;
            }
            if (LIST_ITEM.test(l)) {
                const items = [];
                while (i < n) {
                    const li = LIST_ITEM.exec(lines[i]);
                    if (li) {
                        const item = { indent: li[1].replace(/\t/g, "    ").length, ordered: /\d/.test(li[2]), text: li[3] };
                        if (items.length && item.indent === items[0].indent && item.ordered !== items[0].ordered) break; // bullet list followed by numbered one
                        items.push(item); i++; continue;
                    }
                    if (blank(lines[i]) && i + 1 < n && LIST_ITEM.test(lines[i + 1])) { i++; continue; }
                    if (/^\s{2,}\S/.test(lines[i]) && items.length) { items.at(-1).text += " " + lines[i].trim(); i++; continue; }
                    break;
                }
                out.push(buildList(items, 0, items[0].indent).html);
                continue;
            }
            const p = [];
            do { p.push(lines[i++]); }
            while (i < n && !blank(lines[i]) && !/^\s{0,3}(`{3,}|~{3,}|#{1,4}\s|>)/.test(lines[i]) && !LIST_ITEM.test(lines[i]) && !(lines[i].includes("|") && i + 1 < n && sep(lines[i + 1])));
            const solo = /^\u0001(\d+)\u0002$/.exec(p.join("\n").trim());
            if (solo && mathStore?.[solo[1]]?.display) out.push(`<div class="mathbox">${mathHtml(mathStore[solo[1]])}</div>`);
            else out.push(`<p>${p.map(inline).join("<br>")}</p>`);
        }
        return out.join("");
    }

    window.paroxysmAI = {
        MODELS, PROVIDER_LABELS, modelById, settings, usage, capLeft, nextReset, resolve, defaultModelId, onModels, CAP,
        run, prepareImage, store, render, titleFrom, AIError
    };
})();
