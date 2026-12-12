// paroxysm loader worker: verifies m.json files, serves them and runs controller.sw.js + sw-glue.js virtually
const ORIGIN = location.origin;
const BASE = new URL(self.registration.scope).pathname;
const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const DEV = LOCAL && new URLSearchParams(location.search).has("dev");
// on jsDelivr scope is /gh/<owner>/<repo>@<branch>/: manifest also from GitHub, files from @<commit>
const GH = BASE.match(/^\/gh\/([^/]+)\/([^/@]+)@([^/]+)\/$/);
// jsdelivr's own hostnames plus github; third-party mirrors left out on purpose
const MIRRORS = ["cdn", "fastly", "gcore", "testingcf", "quantil", "originfastly"].map(h => `https://${h}.jsdelivr.net`).filter(o => o !== ORIGIN);
const githubAt = ref => `https://raw.githubusercontent.com/${GH[1]}/${GH[2]}/${ref}/`;
const HEADS = LOCAL ? ["m.local.json", "m.json"].map(p => urlOf(p))
    : [urlOf("m.json"), ...(GH ? [...MIRRORS.map(o => `${o}/gh/${GH[1]}/${GH[2]}@${GH[3]}/m.json`), githubAt(GH[3]) + "m.json"] : [])];
const COMMIT = /^[0-9a-f]{40}$/;
// release signing keys (ECDSA P-256 from tools/keygen.mjs); a second entry allows replacing a key
const KEYS = [
    { kty: "EC", crv: "P-256", x: "kDkvoZVSDxPQoA2WK29e4Kl06Ee7CxzyDWEMMADhF1M", y: "--MHVnutqAIT9NRDPmN15QAHV6cph43Kh0o7iJw7wjw" }
];
// cdn.jsdelivr.net shared by every repo so caches are namespaced by scope
const NS = "paroxysm-ld:" + BASE + ":";
const STATE = NS + "state";
const DEFAULT_SW = ["controller/controller.sw.js", "sw-glue.js"];
const TYPES = {
    html: "text/html; charset=utf-8",
    js: "text/javascript; charset=utf-8",
    mjs: "text/javascript; charset=utf-8",
    css: "text/css; charset=utf-8",
    json: "application/json",
    map: "application/json",
    wasm: "application/wasm",
    svg: "image/svg+xml",
    png: "image/png",
    ico: "image/x-icon",
    woff2: "font/woff2",
    txt: "text/plain; charset=utf-8"
};

let manifest = null;
let app = null;
let lastCheck = 0;
const inflight = new Map();

function urlOf(path, base = ORIGIN + BASE) { return base + path.split("/").map(encodeURIComponent).join("/"); }
const typeOf = path => TYPES[path.split(".").pop().toLowerCase()] || "application/octet-stream";
const cacheOf = m => NS + m.seq;
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const log = (...a) => console.info("[paroxysm] loader:", ...a);

async function readState(key) {
    const r = await (await caches.open(STATE)).match(ORIGIN + BASE + "__" + key);
    return r ? r.json() : null;
}

async function writeState(key, value) {
    const c = await caches.open(STATE);
    if (value == null) await c.delete(ORIGIN + BASE + "__" + key);
    else await c.put(ORIGIN + BASE + "__" + key, new Response(JSON.stringify(value)));
}

let keys = null;

async function verified(sig) {
    keys ??= Promise.all(KEYS.map(k => crypto.subtle.importKey("jwk", k, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])));
    const s = Uint8Array.from(atob(sig.s), c => c.charCodeAt(0));
    const text = new TextEncoder().encode(sig.m);
    for (const key of await keys) if (await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, s, text)) return true;
    return false;
}

// wisp tunnel for when https is blocked: epoxy from installed build, server shell last used then config list
let tunnel = null;

function probe(url) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(url);
        const timer = setTimeout(() => { ws.close(); reject(new Error("timed out")); }, 5000);
        ws.onopen = () => { clearTimeout(timer); ws.close(); resolve(); };
        ws.onerror = () => { clearTimeout(timer); reject(new Error("connection failed")); };
    });
}

async function openTunnel() {
    const m = manifest ?? (await readState("current")) ?? (await readState("next"));
    const cache = m && await caches.open(cacheOf(m));
    const [epoxy, config] = cache ? await Promise.all(["epoxy/index.js", "paroxysm.config.js"].map(p => cache.match(urlOf(p)))) : [];
    if (!epoxy) throw new Error("no installed build to tunnel with");
    if (!self.EpoxyTransport) new Function(await epoxy.text()).call(self);
    const win = {};
    if (config) new Function("window", await config.text())(win);
    const decode = s => { try { return atob(s).split("").reverse().join(""); } catch { return ""; } };
    const servers = new Set([(await readState("wisp"))?.url, ...(win.PAROXYSM_CONFIG?.wispServers ?? []).map(decode)].filter(Boolean));
    for (const url of servers) {
        try {
            await probe(url);
            const t = new self.EpoxyTransport.default({ wisp: url });
            await t.init();
            await t.request(new URL("http://example.com/"), "HEAD", null, [], undefined); // some servers answer but refuse every site
            log("https blocked, downloading through wisp server", url);
            return t;
        } catch (err) { console.warn("[paroxysm] loader: wisp server failed:", url, err.message); }
    }
    throw new Error("no wisp server answered");
}

async function viaTunnel(url) {
    tunnel ??= openTunnel().catch(err => { tunnel = null; throw err; });
    const t = await tunnel;
    try {
        const r = await t.request(new URL(url), "GET", null, [], undefined);
        return new Response(r.body, { status: r.status, statusText: r.statusText, headers: r.headers });
    } catch (err) { tunnel = null; throw err; }
}

// a host that hangs (some filters do) must not stall install forever
const direct = url => fetch(url, { cache: "no-store", signal: AbortSignal.timeout(45000) });
// signature and sha-256 checks make tunnelled copies as safe as direct ones
const routes = () => LOCAL || DEV ? [direct] : [direct, viaTunnel];

// online only signed text in sig.m counts and plain fields are ignored; localhost also takes unsigned m.local.json
async function readManifest(url, get = direct) {
    const r = await get(url);
    if (!r.ok) throw new Error(url + ": HTTP " + r.status);
    const data = await r.json();
    let m;
    if (typeof data.sig?.s === "string" && typeof data.sig?.m === "string") {
        if (!(await verified(data.sig))) throw new Error(url + ": bad signature");
        m = JSON.parse(data.sig.m);
    } else if (LOCAL) m = data;
    else throw new Error(url + ": not signed");
    if (m.v !== 1 || !m.files || !m.seq) throw new Error(url + ": unknown format");
    if (!LOCAL && !COMMIT.test(m.ref)) throw new Error(url + ": not a release");
    return m;
}

// localhost: first manifest that exists; online: newest of all heads since jsDelivr may serve stale @branch copy
async function fetchManifest() {
    if (LOCAL) {
        for (const url of HEADS) { try { return await readManifest(url); } catch {} }
        throw new Error("no m.local.json or m.json found");
    }
    let found = [];
    for (const get of routes()) {
        found = (await Promise.allSettled(HEADS.map(url => readManifest(url, get)))).filter(r => r.status === "fulfilled").map(r => r.value);
        if (found.length) break;
    }
    if (!found.length) throw new Error("no manifest could be read");
    return found.reduce((a, b) => b.seq > a.seq ? b : a);
}

// release files come from their commit which never changes: own host, other jsdelivr hosts, github, own folder
const basesOf = m => GH && COMMIT.test(m.ref)
    ? [...[ORIGIN, ...MIRRORS].map(o => `${o}/gh/${GH[1]}/${GH[2]}@${m.ref}/`), githubAt(m.ref), ORIGIN + BASE]
    : [ORIGIN + BASE];
let lastGood = null; // base that answered last; tried first

async function download(m, path, cache) {
    let error;
    const bases = basesOf(m);
    if (bases.includes(lastGood)) bases.unshift(...bases.splice(bases.indexOf(lastGood), 1));
    for (const get of routes()) for (const base of bases) {
        try {
            const r = await get(urlOf(path, base));
            if (!r.ok) throw new Error(path + ": HTTP " + r.status);
            const data = await r.arrayBuffer();
            if (b64(await crypto.subtle.digest("SHA-256", data)) !== m.files[path][0]) throw new Error(path + " failed its sha-256 check");
            await cache.put(urlOf(path), new Response(data, { headers: { "content-type": typeOf(path) } }));
            if (get === direct) lastGood = base;
            return;
        } catch (err) { error = err; }
    }
    throw error;
}

async function file(m, path) {
    if (!m.files[path]) throw new Error(path + " is not in m.json");
    const cache = await caches.open(cacheOf(m));
    const hit = await cache.match(urlOf(path));
    if (hit) return hit;
    const key = cacheOf(m) + path;
    if (!inflight.has(key)) inflight.set(key, download(m, path, cache).finally(() => inflight.delete(key)));
    await inflight.get(key);
    return cache.match(urlOf(path));
}

async function each(list, n, fn) {
    const queue = [...list];
    await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await fn(queue.shift()); }));
}

function warm() {
    if (manifest) each(manifest.warm || [], 2, p => file(manifest, p).catch(err => console.warn("[paroxysm] loader:", err.message)));
}

// verified build in next becomes current on next shell load
async function promote() {
    const next = await readState("next");
    if (!next || next.seq === manifest?.seq) return;
    const old = manifest;
    manifest = next;
    await writeState("current", next);
    await writeState("next", null);
    if (old) await caches.delete(cacheOf(old));
    log("now on build", next.seq);
    warm();
}

async function refresh() {
    if (Date.now() - lastCheck < 30000) return;
    lastCheck = Date.now();
    try {
        const m = await fetchManifest();
        const next = await readState("next");
        if (m.seq <= (manifest?.seq ?? 0) || m.seq === next?.seq) return;
        await each(m.boot, 4, p => file(m, p));
        if (next) await caches.delete(cacheOf(next));
        await writeState("next", m);
        log("build", m.seq, "downloaded; reload paroxysm to use it");
    } catch (err) {
        console.warn("[paroxysm] loader: update check failed:", err.message);
    }
}

function capture(sources) {
    const handlers = {};
    self.addEventListener = (type, fn) => { (handlers[type] ||= []).push(fn); };
    try { new Function(sources.join("\n;\n")).call(self); }
    finally { delete self.addEventListener; }
    return handlers;
}

function dispatch(handlers, type, event) {
    for (const fn of handlers[type] || []) {
        try { typeof fn === "function" ? fn.call(self, event) : fn.handleEvent(event); }
        catch (err) { console.error("[paroxysm] loader: " + type + " handler threw:", err); }
    }
}

// app worker evaluated once per worker start on first event needing it
function appReady() {
    return app ??= (async () => {
        if (DEV) {
            log("dev mode: files come straight from the server without checks");
            return capture(await Promise.all(DEFAULT_SW.map(async p => (await fetch(urlOf(p), { cache: "no-store" })).text())));
        }
        manifest ??= (await readState("current")) ?? (await readState("next"));
        if (!manifest) throw new Error("no build installed");
        return capture(await Promise.all((manifest.sw || DEFAULT_SW).map(async p => (await file(manifest, p)).text())));
    })().catch(err => { app = null; throw err; });
}

// index.svg is outside m.json; last good copy opens installed build when its server is blocked
async function entry(request) {
    const cache = await caches.open(STATE);
    const key = ORIGIN + BASE + "__entry";
    try {
        const r = await fetch(request);
        if (!r.ok || !r.headers.get("content-type")?.includes("svg")) throw new Error("HTTP " + r.status);
        await cache.put(key, r.clone());
        return r;
    } catch (err) {
        const saved = await cache.match(key);
        if (!saved) throw err;
        log("index.svg unreachable (" + err.message + "), using saved copy");
        return saved;
    }
}

const failure = (status, text) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

async function respond(e, url) {
    let handlers;
    try { handlers = await appReady(); }
    catch (err) { return failure(503, "paroxysm's loader could not start: " + err.message); }
    let answer = null;
    dispatch(handlers, "fetch", {
        type: "fetch",
        request: e.request,
        clientId: e.clientId,
        resultingClientId: e.resultingClientId,
        preloadResponse: e.preloadResponse,
        respondWith: r => { answer ??= r; },
        waitUntil: p => { try { e.waitUntil(p); } catch {} }
    });
    if (answer) return answer;
    if (DEV) return fetch(e.request);
    const path = decodeURIComponent(url.pathname.slice(BASE.length)) || "index.html";
    if (path === "index.svg" && e.request.mode === "navigate") return entry(e.request);
    if (e.request.method !== "GET" || !manifest.files[path]) return fetch(e.request);
    if (e.request.mode === "navigate" && path === "index.html") {
        await promote();
        e.waitUntil(refresh());
    }
    try { return await file(manifest, path); }
    catch (err) {
        console.error("[paroxysm] loader:", err);
        return failure(502, "paroxysm could not load " + path + ": " + err.message);
    }
}

// index.svg is not controlled yet while installing so include uncontrolled pages
async function notify(msg) {
    for (const c of await self.clients.matchAll({ includeUncontrolled: true, type: "window" })) c.postMessage(msg);
}

self.addEventListener("install", e => e.waitUntil((async () => {
    if (!DEV) {
        const m = await fetchManifest();
        let done = 0;
        await each(m.boot, 4, async p => { await file(m, p); notify({ ld: "progress", done: ++done, total: m.boot.length }); });
        await writeState("next", m);
        await entry(new Request(urlOf("index.svg"))).catch(() => {});
        log("installed build", m.seq, "(" + m.boot.length + " files checked)");
    }
    await self.skipWaiting();
})()));

self.addEventListener("activate", e => e.waitUntil((async () => {
    if (!DEV) {
        manifest = await readState("current");
        await promote();
        const keep = new Set([STATE, cacheOf(manifest), ...[await readState("next")].filter(Boolean).map(cacheOf)]);
        for (const name of await caches.keys()) if (name.startsWith(NS) && !keep.has(name)) await caches.delete(name);
        warm();
    }
    await self.clients.claim();
})()));

self.addEventListener("fetch", e => {
    const url = new URL(e.request.url);
    if (url.origin !== ORIGIN || !url.pathname.startsWith(BASE)) return;
    e.respondWith(respond(e, url));
});

self.addEventListener("message", e => {
    if (e.data?.ld === "status") {
        e.waitUntil(appReady().catch(() => {}).then(() => e.source?.postMessage({ ld: "status", dev: DEV, seq: manifest?.seq ?? null, ref: manifest?.ref ?? null })));
        return;
    }
    if (e.data?.ld === "wisp") {
        if (/^wss?:\/\/\S+$/i.test(e.data.url)) e.waitUntil(writeState("wisp", { url: e.data.url }));
        return;
    }
    e.waitUntil(appReady().then(h => dispatch(h, "message", e)));
});

for (const type of ["push", "notificationclick"]) {
    self.addEventListener(type, e => e.waitUntil(appReady().then(h => dispatch(h, type, e))));
}
