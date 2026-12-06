// points controller config and mirage's register("/sw.js") at paroxysm's folder; load after controller.api.js
(() => {
    const base = new URL(".", location.href).pathname;
    Object.assign($scramjetController.config, {
        prefix: base + "Kw3vRn8p/",
        scramjetPath: base + "scramjet/scramjet.js",
        injectPath: base + "controller/controller.inject.js",
        wasmPath: base + "scramjet/scramjet.wasm",
        // proxied addresses as xor'd hex; functions get stringified into proxied pages so no outside references
        codec: {
            encode: s => {
                if (!s) return s;
                const k = [83, 17, 201, 66, 9, 144, 230, 58, 115];
                let out = "";
                new TextEncoder().encode(s).forEach((b, i) => { out += ((b ^ k[i % k.length]) + 256).toString(16).slice(1); });
                return out;
            },
            decode: s => {
                if (!s) return s;
                if (!/^(?:[0-9a-f]{2})+$/i.test(s)) { try { return decodeURIComponent(s); } catch { return s; } }
                const k = [83, 17, 201, 66, 9, 144, 230, 58, 115];
                return new TextDecoder().decode(Uint8Array.from(s.match(/../g), (h, i) => parseInt(h, 16) ^ k[i % k.length]));
            }
        }
    });

    // chromium crashes tab (STATUS_BREAKPOINT) on view transitions in proxied youtube; scramjet issue 222
    const SKIP_TRANSITIONS = /(^|\.)youtube\.com$/;
    const { Controller, ManagedPlugin } = $scramjetController;
    class SkipViewTransitions extends ManagedPlugin {
        constructor() { super("paroxysm-skip-view-transitions", []); }
        install(frame) {
            super.install(frame);
            this.tap(frame.hooks.init.post, ({ client }) => {
                if (!SKIP_TRANSITIONS.test(client.url.hostname)) return;
                client.Proxy("Document.prototype.startViewTransition", { apply(ctx) { ctx.call()?.skipTransition?.(); } });
            });
        }
    }
    const createFrame = Controller.prototype.createFrame;
    Controller.prototype.createFrame = function (element, options = {}) {
        return createFrame.call(this, element, { ...options, plugins: [...(options.plugins ?? []), new SkipViewTransitions()] });
    };

    const sw = navigator.serviceWorker;
    if (!sw) return;
    const register = sw.register.bind(sw);
    const rootSw = new URL("/sw.js", location.origin).href;
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    const parsed = () => document.readyState === "loading" ? new Promise(r => document.addEventListener("DOMContentLoaded", r, { once: true })) : Promise.resolve();
    // live server injects a reload script into html so hashes never match there
    const liveServer = () => {
        const walker = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
        while (walker.nextNode()) if (walker.currentNode.data.includes("Code injected by live-server")) return true;
        return false;
    };

    sw.register = async (url, options) => {
        if (new URL(url, location.href).href !== rootSw) return register(url, options);
        await parsed();
        const dev = local && (new URLSearchParams(location.search).has("dev") || liveServer());
        if (dev) console.warn("[paroxysm] dev mode: files are loaded without hash checks.");
        const fail = err => {
            console.error("[paroxysm] loader worker failed to install:", err);
            setTimeout(() => window.paroxysmPill?.("error", "paroxysm couldn't install its files. Reload to try again.", 0));
        };
        let reg;
        try { reg = await register(base + "loader-sw.js" + (dev ? "?dev=1" : ""), { ...options, scope: base, updateViaCache: "none" }); }
        catch (err) { fail(err); throw err; }
        // register resolves before install so failed checks appear as redundant worker
        const w = reg.installing;
        if (w && !reg.active) w.addEventListener("statechange", () => {
            if (w.state === "redundant" && !reg.active) fail(new Error("install failed; the worker's console has the reason"));
        });
        return reg;
    };
})();
