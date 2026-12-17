// shared AI page parts as paroxysmAI.ui (needs paroxysm-ai.js first)
(() => {
    const AI = window.paroxysmAI;
    if (!AI) return;
    const NS = "http://www.w3.org/2000/svg";

    function h(tag, props = {}, ...kids) {
        const e = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (v == null || v === false) continue;
            if (k === "class") e.className = v;
            else if (k === "text") e.textContent = v;
            else if (k === "html") e.innerHTML = v;
            else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
            else e.setAttribute(k, v === true ? "" : v);
        }
        kids.flat().forEach(c => c != null && c !== false && e.append(c));
        return e;
    }
    function icon(name) {
        const s = document.createElementNS(NS, "svg");
        s.setAttribute("class", "icon");
        s.setAttribute("aria-hidden", "true");
        const u = document.createElementNS(NS, "use");
        u.setAttribute("href", "#i-" + name);
        s.append(u);
        return s;
    }
    const inShell = window.parent !== window;
    const openUrl = url => inShell ? window.parent.postMessage({ type: "paroxysm-open-url", url }, location.origin) : window.open(url, "_blank", "noopener");
    const timeText = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

    function dismiss(back) {
        if (!back.isConnected || back.classList.contains("closing")) return;
        if (getComputedStyle(back).animationName === "none") { back.remove(); return; } // reduced motion
        back.classList.add("closing");
        back.addEventListener("animationend", e => { if (e.target === back) back.remove(); });
        setTimeout(() => back.remove(), 400);
    }
    // content: node or array of nodes. actions: [{ label, primary, danger, run }]
    function dialog({ title, content, actions = [], wide = false, onclose }) {
        const items = [].concat(content);
        items.forEach((c, i) => c.style?.setProperty("--i", i));
        const back = h("div", { class: "modal-back" });
        const box = h("div", { class: "modal glass" + (wide ? " wide" : ""), role: "dialog", "aria-label": title }, h("h3", { text: title }), h("div", { class: "m-body" }, items));
        let closed = false;
        const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
        function close() {
            if (closed) return;
            closed = true;
            removeEventListener("keydown", onKey, true);
            dismiss(back);
            onclose?.();
        }
        addEventListener("keydown", onKey, true);
        if (actions.length) box.append(h("div", { class: "actions" }, actions.map(a =>
            h("button", { class: "btn" + (a.primary ? " primary" : "") + (a.danger ? " danger" : ""), text: a.label, onclick: async () => { if ((await a.run?.()) !== false) close(); } }))));
        back.addEventListener("pointerdown", e => { if (e.target === back) close(); });
        back.append(box);
        document.body.append(back);
        return { close, box };
    }
    const confirmBox = (title, text, ok) => new Promise(resolve => {
        let answer = false;
        dialog({ title, content: h("p", { class: "modal-text", text }), onclose: () => resolve(answer), actions: [
            { label: "Cancel" }, { label: ok, primary: true, run: () => { answer = true; } }] });
    });
    function askText(title, label, value) {
        return new Promise(resolve => {
            let answer = null;
            const field = h("input", { class: "text-input", type: "text", autocomplete: "off", spellcheck: "false", "aria-label": label });
            field.value = value ?? "";
            const d = dialog({ title, content: h("label", { class: "field" }, h("span", { text: label }), field), onclose: () => resolve(answer), actions: [
                { label: "Cancel" }, { label: "Save", primary: true, run: () => { answer = field.value.trim(); } }] });
            field.addEventListener("keydown", e => { if (e.key === "Enter") { answer = field.value.trim(); d.close(); } });
            field.focus(); field.select();
        });
    }

    // style: "card" (Settings > AI) or "dialog" (assistant page); returns array of elements
    function aiSettings({ style = "card", focusProvider = "", onChange, onDeleteAll, confirm = confirmBox } = {}) {
        const card = style === "card";
        const changed = () => onChange?.();
        const titleEl = text => h(card ? "h3" : "h4", { class: card ? "card-title" : "ais-title", text });
        function section({ title, desc, body, side, link }) {
            const d = desc ? h("p", { class: card ? "card-desc" : "ais-desc", text: desc }) : null;
            const wrap = (...kids) => card ? h("div", { class: "card", "data-rise": "" }, kids) : h("div", { class: "ais" }, kids);
            if (side) {
                if (d) d.style.marginBottom = "0";
                return wrap(h("div", { class: "row" }, h("div", {}, titleEl(title), d), side));
            }
            return wrap(h("div", { class: "ais-head" }, titleEl(title), link), d, body);
        }

        const s = AI.settings.get();
        const instr = h("textarea", { class: "text-input ais-area", maxlength: "1500", placeholder: "For example: explain things simply, keep answers short.", "aria-label": "Custom instructions" });
        instr.value = s.instructions || "";
        instr.addEventListener("change", () => { AI.settings.set({ instructions: instr.value.trim() }); changed(); });

        const u = AI.usage.get();
        const usage = h("div", { class: "ais-usage" },
            h("span", { text: `${u.capped} of ${AI.CAP} messages used today` }),
            h("span", { text: `${Math.max(0, AI.CAP - u.capped)} left` }),
            h("span", { text: `${u.chars.toLocaleString()} characters and ${u.images} images sent` }),
            h("span", { text: "Resets at " + timeText(AI.nextReset()) }));

        const deleteBtn = h("button", { class: "btn danger", text: "Delete all" });
        deleteBtn.addEventListener("click", async () => {
            if (!(await confirm("Delete all chats?", "Every saved chat will be removed from this browser. This can't be undone.", "Delete all"))) return;
            await AI.store.clear();
            deleteBtn.textContent = "Deleted";
            setTimeout(() => deleteBtn.textContent = "Delete all", 2000);
            onDeleteAll?.();
        });

        return [
            section({ title: "Models", desc: "Every model is free and needs no key or sign-in. paroxysm sends each one through a keyless provider and switches to a backup if one is busy. You can send up to " + AI.CAP + " messages a day." }),
            section({ title: "Custom instructions", desc: "Added to every chat. Handy for telling it how you like answers written.", body: instr }),
            section({ title: "Today", body: usage }),
            section({ title: "Delete all chats", desc: "Removes every saved chat from this browser.", side: deleteBtn }),
            section({ title: "Privacy", desc: "Your prompts leave your browser and go to paroxysm's AI worker, which passes them to the model's provider (Cloudflare, Groq or Google). Don't send passwords or personal details." })
        ];
    }

    AI.ui = { h, icon, openUrl, timeText, dialog, confirmBox, askText, aiSettings };
})();
