// paroxysm music edge proxy: a thin reverse proxy that forwards /api/music/* to the
// x8music backend so the browser talks to a same-origin-ish *.workers.dev URL and the
// real backend host stays hidden (it lives only in the MUSIC_BACKEND secret, never in git).
//
// It is transparent on purpose: method, query, Range and the response body/status all pass
// through untouched, so ranged audio (HTTP 206, Content-Range, seeking) keeps working.
//
// deploy: see README.md. set the backend origin with:
//   wrangler secret put MUSIC_BACKEND   (e.g. https://paromusic.fasoclash.com)

const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Range",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, Content-Type"
};

// request headers we must not forward (the subrequest sets its own host/encoding/cf-*)
const STRIP = new Set(["host", "connection", "content-length", "accept-encoding", "cf-connecting-ip", "cf-ipcountry", "cf-ray", "cf-visitor", "x-forwarded-for", "x-forwarded-proto", "x-real-ip"]);

export default {
    async fetch(request, env) {
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

        const backend = (env.MUSIC_BACKEND || "").replace(/\/+$/, "");
        if (!backend) return json({ error: "MUSIC_BACKEND is not set on this worker" }, 500);

        const url = new URL(request.url);
        // only proxy the music API surface; everything else is not ours
        if (!url.pathname.startsWith("/api/music")) return json({ error: "not found" }, 404);

        const target = backend + url.pathname + url.search;
        const headers = new Headers();
        for (const [k, v] of request.headers) if (!STRIP.has(k.toLowerCase())) headers.set(k, v);

        const method = request.method;
        const init = {
            method,
            headers,
            redirect: "manual",
            body: method === "GET" || method === "HEAD" ? undefined : request.body
        };
        if (init.body) init.duplex = "half"; // required by workers when streaming a request body

        let res;
        try {
            res = await fetch(target, init);
        } catch (e) {
            return json({ error: "upstream fetch failed", detail: String(e && e.message || e) }, 502);
        }

        // pass the response straight through (status + body stream), just add CORS
        const out = new Headers(res.headers);
        for (const [k, v] of Object.entries(CORS)) out.set(k, v);
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
    }
};

function json(obj, status) {
    return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
