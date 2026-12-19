// user settings in localStorage shared by every page; loaded in <head> to theme before first paint
(() => {
    const KEY = "paroxysm:settings";

    const DEFAULTS = {
        accent: "#ae72df", // "Paroxysm" main accent
        theme: "dark", // "dark" | "light"
        animatedBackground: true,
        searchEngine: "duckduckgo",
        customSearchUrl: "", // needs %s e.g. https://example.com/?q=%s
        searchSuggestions: true,
        sidebarOrder: ["games", "assistant", "music", "settings"],
        tabCloak: "classroom", // id from CLOAKS; on by default
        tabCloakLast: "classroom", // preset menu switches back on
        bookmarksBar: true, // false hides bookmarks bar
        charMask: 0, // 0 to 100 in steps of 10
        panicKey: "`",
        panicTemplate: "classroom", // id from PANIC_TEMPLATES
        panicCustomUrl: "",
        wispPreferred: "", // wisp id to try first; empty = automatic
        customWisp: [], // wisp URLs added by user
        wallpaper: "", // file from WALLPAPERS; empty = Color Bends on Home
        wallpaperBlur: true,
        wallpaperBlurAmount: 28, // px, 4 to 60
        wallpaperTheme: "dark", // picked from wallpaper brightness; replaces theme while a wallpaper is set
        welcomed: false // first-visit popup shown
    };

    // one-word accent names; first is default
    const ACCENTS = [
        { name: "Paroxysm", hex: "#ae72df" },
        { name: "Glacier", hex: "#7ccbef" },
        { name: "Sunset", hex: "#f59a5b" },
        { name: "Jade", hex: "#4fb580" },
        { name: "Ember", hex: "#f2643a" },
        { name: "Rose", hex: "#ec6c9a" },
        { name: "Ocean", hex: "#4a8fe0" },
        { name: "Mint", hex: "#7fddb5" },
        { name: "Gold", hex: "#e8c04a" },
        { name: "Crimson", hex: "#e04b5a" },
        { name: "Orchid", hex: "#d077d8" },
        { name: "Slate", hex: "#8c97a8" }
    ];

    const ENGINES = {
        duckduckgo: { name: "DuckDuckGo", url: "https://duckduckgo.com/?q=", suggest: "https://duckduckgo.com/ac/?type=list&q=", about: "Private search that doesn't track you" },
        brave: { name: "Brave", url: "https://search.brave.com/search?q=", suggest: "https://search.brave.com/api/suggest?q=", about: "Private search with its own index" },
        google: { name: "Google", url: "https://www.google.com/search?q=", suggest: "https://suggestqueries.google.com/complete/search?client=firefox&q=", about: "The search engine everyone knows" },
        ecosia: { name: "Ecosia", url: "https://www.ecosia.org/search?q=", suggest: "https://ac.ecosia.org/autocomplete?type=list&q=", about: "Its profits help plant trees" }
    };

    // images in assets/wallpapers, shown in this order: { name: "Sunset Alps", file: "sunset-alps.jpg" }
    // optional accent: "#hex" overrides color picked from image; credit: "Photo by ... on Unsplash" and creditUrl show on Home
    // run python tools/thumbs.py after adding one
    const WALLPAPERS = [
        { name: "Highlands", file: "highlands.jpg", credit: "Photo by Jack Anstey on Unsplash", creditUrl: "https://unsplash.com/@jack_anstey" },
        { name: "Iceland", file: "iceland.jpg", credit: "Photo by Luca Micheli on Unsplash", creditUrl: "https://unsplash.com/@lucamicheli" },
        { name: "Forest", file: "forest.jpg", credit: "Photo by JOHN TOWNER on Unsplash", creditUrl: "https://unsplash.com/@heytowner" },
        { name: "Mountain Valley", file: "mountain-valley.jpg", credit: "Photo by Kalen Emsley on Unsplash", creditUrl: "https://unsplash.com/@kalenemsley" },
        { name: "Canyon", file: "canyon.jpg", credit: "Photo by Ashim D'Silva on Unsplash", creditUrl: "https://unsplash.com/@randomlies" },
        { name: "El Capitan", file: "el-capitan.jpg", credit: "Photo by Adam Kool on Unsplash", creditUrl: "https://unsplash.com/@adamkool" },
    ];

    // tab disguise presets: title and icon site; icon overrides google favicon service where it only gives the google logo
    const CLOAKS = [
        { id: "off", label: "Off" },
        { id: "docs", label: "Google Docs", title: "Untitled document - Google Docs", domain: "docs.google.com" },
        { id: "classroom", label: "Google Classroom", title: "Home - Classroom", domain: "classroom.google.com", icon: "https://ssl.gstatic.com/classroom/favicon.png" },
        { id: "drive", label: "Google Drive", title: "My Drive - Google Drive", domain: "drive.google.com" },
        { id: "canvas", label: "Canvas", title: "Dashboard", domain: "canvas.instructure.com" },
        { id: "khan", label: "Khan Academy", title: "Khan Academy | Free Online Courses", domain: "khanacademy.org" },
        { id: "wikipedia", label: "Wikipedia", title: "Wikipedia, the free encyclopedia", domain: "wikipedia.org" },
        { id: "notion", label: "Notion", title: "Notion \u2013 The all-in-one workspace", domain: "notion.so" },
        { id: "github", label: "GitHub", title: "GitHub", domain: "github.com" }
    ];

    const PANIC_TEMPLATES = [
        { id: "classroom", label: "Google Classroom", url: "https://classroom.google.com" },
        { id: "docs", label: "Google Docs", url: "https://docs.google.com" },
        { id: "drive", label: "Google Drive", url: "https://drive.google.com" },
        { id: "canvas", label: "Canvas", url: "https://canvas.instructure.com" },
        { id: "khan", label: "Khan Academy", url: "https://www.khanacademy.org" },
        { id: "wikipedia", label: "Wikipedia", url: "https://www.wikipedia.org" },
        { id: "google", label: "Google", url: "https://www.google.com" },
        { id: "custom", label: "Custom" }
    ];

    const SIDEBAR_ITEMS = ["games", "assistant", "music", "settings"];

    const listeners = new Set();
    let cache = null;

    function read() {
        try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; }
        catch { return { ...DEFAULTS }; }
    }
    const get = () => (cache ??= read());

    // keep known links once each; append missing ones
    function sidebarOrder() {
        const seen = [];
        for (const k of (get().sidebarOrder ?? []).map(x => x === "ai" ? "assistant" : x)) if (SIDEBAR_ITEMS.includes(k) && !seen.includes(k)) seen.push(k);
        for (const k of SIDEBAR_ITEMS) {
            if (seen.includes(k)) continue;
            // link added later goes above Settings
            if (seen[seen.length - 1] === "settings") seen.splice(seen.length - 1, 0, k);
            else seen.push(k);
        }
        return seen;
    }

    function parseHex(hex) {
        const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim());
        if (!m) return null;
        let h = m[1];
        if (h.length === 3) h = h.split("").map(c => c + c).join("");
        return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
    }

    // WCAG relative luminance: text on accent is black or white
    function relativeLuminance([r, g, b]) {
        const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    }

    function applyAccent(hex) {
        const rgb = parseHex(hex) ?? parseHex(DEFAULTS.accent);
        const [r, g, b] = rgb;
        const lighter = rgb.map(v => Math.round(v + (255 - v) * 0.25));
        const L = relativeLuminance(rgb);
        const darkText = (L + 0.05) / 0.05 > 1.05 / (L + 0.05); // contrast with black beats white
        const s = document.documentElement.style;
        s.setProperty("--accent", `rgb(${r}, ${g}, ${b})`);
        s.setProperty("--accent-rgb", `${r}, ${g}, ${b}`);
        s.setProperty("--accent-2", `rgb(${lighter.join(", ")})`);
        s.setProperty("--on-accent", darkText ? "#0a0a0a" : "#ffffff");
    }

    function applyTheme(theme) {
        document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
    }

    const wallpaper = () => WALLPAPERS.find(w => w.file === get().wallpaper) ?? null;
    const theme = () => wallpaper() ? get().wallpaperTheme : get().theme;
    const wallUrl = w => "assets/wallpapers/" + w.file;
    const thumbUrl = w => "assets/wallpapers/thumbs/" + w.file.replace(/\.\w+$/, "") + ".webp";

    function applyWallpaper() {
        const w = wallpaper(), root = document.documentElement;
        root.classList.toggle("wall", !!w);
        const blur = !!w && get().wallpaperBlur !== false;
        root.classList.toggle("wall-blur", blur);
        root.style.setProperty("--wall-blur", blur ? Math.min(60, Math.max(4, Number(get().wallpaperBlurAmount) || 28)) + "px" : "0px");
        if (w) root.style.setProperty("--wall", `url("${wallUrl(w)}")`);
        else root.style.removeProperty("--wall");
    }

    function hsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
        if (!d) return [0, 0, l];
        const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
    }
    function hslHex(h, s, l) {
        const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
        return "#" + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, "0")).join("");
    }

    // strongest hue of preview becomes accent; average brightness picks light or dark
    function analyzeWallpaper(w) {
        return new Promise(resolve => {
            const img = new Image();
            img.onerror = () => resolve(null);
            img.onload = () => {
                const c = document.createElement("canvas");
                c.width = c.height = 48;
                const ctx = c.getContext("2d", { willReadFrequently: true });
                ctx.drawImage(img, 0, 0, 48, 48);
                const px = ctx.getImageData(0, 0, 48, 48).data;
                const bins = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
                let lum = 0;
                for (let i = 0; i < px.length; i += 4) {
                    const rgb = [px[i], px[i + 1], px[i + 2]];
                    lum += relativeLuminance(rgb);
                    const [h, s, l] = hsl(...rgb);
                    if (s < .2 || l < .1 || l > .92) continue;
                    const wt = s * (1 - Math.abs(l - .55));
                    const bin = bins[Math.floor(h / 15) % 24];
                    bin.w += wt; bin.r += rgb[0] * wt; bin.g += rgb[1] * wt; bin.b += rgb[2] * wt;
                }
                const top = bins.reduce((a, b) => b.w > a.w ? b : a);
                const look = { wallpaperTheme: lum / (px.length / 4) > .3 ? "light" : "dark" };
                if (w.accent && parseHex(w.accent)) look.accent = w.accent;
                else if (top.w > 0) {
                    const [h, s, l] = hsl(top.r / top.w, top.g / top.w, top.b / top.w);
                    look.accent = hslHex(h, Math.min(.85, Math.max(.45, s)), Math.min(.68, Math.max(.52, l)));
                }
                resolve(look);
            };
            img.src = thumbUrl(w);
        });
    }

    let picking = 0;
    async function pickWallpaper(file) {
        const w = WALLPAPERS.find(x => x.file === file), turn = ++picking;
        if (!w) return set({ wallpaper: "" });
        const look = await analyzeWallpaper(w);
        if (turn === picking) set({ wallpaper: file, ...look });
    }

    function changed() {
        applyAccent(get().accent);
        applyTheme(theme());
        applyWallpaper();
        listeners.forEach(fn => { try { fn(get()); } catch (e) { console.error(e); } });
    }

    function set(patch) {
        cache = { ...get(), ...patch };
        try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch {}
        changed();
    }

    // full search URL for query from engine or custom template
    function searchUrl(query) {
        const s = get();
        const q = encodeURIComponent(query);
        if (s.searchEngine === "custom" && /^https?:\/\/.+%s/i.test(s.customSearchUrl)) {
            return s.customSearchUrl.replace("%s", q);
        }
        return (ENGINES[s.searchEngine] ?? ENGINES.brave).url + q;
    }

    // custom engines have no suggestions so DuckDuckGo's stand in
    function suggestUrl(query, engine = get().searchEngine) {
        return (ENGINES[engine] ?? ENGINES.duckduckgo).suggest + encodeURIComponent(query);
    }

    // panic key target or "" if none valid
    function panicUrl() {
        const s = get();
        const t = PANIC_TEMPLATES.find(p => p.id === s.panicTemplate);
        if (t && t.url) return t.url;
        let u = String(s.panicCustomUrl || "").trim();
        if (!u) return "";
        if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = "https://" + u;
        return /^https?:\/\//i.test(u) ? u : "";
    }

    addEventListener("storage", e => { if (e.key === KEY) { cache = null; changed(); } });

    window.paroxysmSettings = {
        get, set, searchUrl, suggestUrl, panicUrl, sidebarOrder, parseHex, theme, wallpaper, wallUrl, thumbUrl, pickWallpaper, analyzeWallpaper,
        defaults: DEFAULTS, engines: ENGINES, accents: ACCENTS, cloaks: CLOAKS, wallpapers: WALLPAPERS,
        panicTemplates: PANIC_TEMPLATES,
        onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); }
    };

    applyAccent(get().accent);
    applyTheme(theme());
    applyWallpaper();
})();