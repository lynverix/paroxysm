// suggestion dropdown for address bar and Home search; rows come from shell's window.paroxysm.suggest
(() => {
    const NS = "http://www.w3.org/2000/svg";
    const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    const icon = name => {
        const svg = document.createElementNS(NS, "svg"), use = document.createElementNS(NS, "use");
        svg.setAttribute("class", "icon");
        svg.setAttribute("aria-hidden", "true");
        use.setAttribute("href", "#i-" + name);
        svg.append(use);
        return svg;
    };

    // app() returns shell API (window.paroxysm) or nothing when page runs on its own
    function attach(input, anchor, app) {
        let list = null, rows = [], local = [], remote = [], at = -1, typed = "", token = 0, timer = 0;
        input.setAttribute("aria-autocomplete", "list");
        input.setAttribute("aria-expanded", "false");

        function hide() {
            clearTimeout(timer);
            token++;
            list?.remove();
            list = null;
            rows = [];
            at = -1;
            input.setAttribute("aria-expanded", "false");
        }

        function place() {
            const r = anchor.getBoundingClientRect();
            Object.assign(list.style, { left: r.left + "px", top: r.bottom + 6 + "px", width: r.width + "px" });
        }

        function highlight(i, fill) {
            at = i;
            list?.querySelectorAll(".sg-row").forEach((row, n) => row.classList.toggle("on", n === i));
            if (fill) input.value = i < 0 ? typed : rows[i].url;
        }

        function draw() {
            const q = typed.trim().toLowerCase();
            const searches = remote.filter(t => !local.some(r => r.label.toLowerCase() === t.toLowerCase()))
                .map(t => ({ icon: "search", label: t, url: t, search: true }));
            rows = [...local, ...searches].slice(0, 8);
            at = -1;
            if (!rows.length || document.activeElement !== input) {
                list?.remove();
                list = null;
                input.setAttribute("aria-expanded", "false");
                return;
            }
            if (!list) {
                list = make("div", "suggest glass");
                list.setAttribute("role", "listbox");
                list.addEventListener("pointerdown", e => e.preventDefault()); // keep focus in input
                document.body.append(list);
                input.setAttribute("aria-expanded", "true");
            }
            place();
            list.replaceChildren(...rows.map((row, i) => {
                const el = make("div", "sg-row");
                el.setAttribute("role", "option");
                const label = make("span", "sg-label");
                // typed part dimmed so completion stands out
                if (row.search && q && row.label.toLowerCase().startsWith(q)) label.append(make("span", "sg-typed", row.label.slice(0, q.length)), row.label.slice(q.length));
                else label.textContent = row.label;
                el.append(icon(row.icon), label);
                if (row.sub) el.append(make("span", "sg-sub", row.sub));
                el.addEventListener("pointermove", () => { if (at !== i) highlight(i, false); });
                el.addEventListener("click", () => pick(row));
                return el;
            }));
        }

        function pick(row) {
            hide();
            input.blur();
            app()?.suggest.pick(row);
        }

        input.addEventListener("input", () => {
            typed = input.value;
            const s = app()?.suggest;
            if (!s || !typed.trim()) { remote = []; hide(); return; }
            const q = typed.trim().toLowerCase();
            local = s.local(typed);
            remote = remote.filter(t => t.toLowerCase().startsWith(q)); // old answers that still fit stay until new ones arrive
            draw();
            clearTimeout(timer);
            const mine = ++token;
            timer = setTimeout(async () => {
                let found = [];
                try { found = await s.remote(typed); } catch {}
                if (mine !== token) return; // newer typing won
                remote = found;
                draw();
            }, 150);
        });

        // capture so a picked row runs before page's own Enter handler
        input.addEventListener("keydown", e => {
            if (!list) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                let i = at + (e.key === "ArrowDown" ? 1 : -1);
                if (i < -1) i = rows.length - 1;
                if (i >= rows.length) i = -1;
                highlight(i, true);
            } else if (e.key === "Escape") {
                e.preventDefault();
                if (at >= 0) input.value = typed;
                hide();
            } else if (e.key === "Enter") {
                if (at < 0) { hide(); return; }
                e.preventDefault();
                e.stopImmediatePropagation();
                pick(rows[at]);
            }
        }, true);

        input.addEventListener("blur", hide);
        addEventListener("resize", hide);
    }

    window.paroxysmSuggest = { attach };
})();
