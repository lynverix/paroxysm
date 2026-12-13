// changelog shown at paroxysm://changelog, newest first; kinds: added, improved, fixed, removed; optional tag shows next to the version
window.PAROXYSM_CHANGELOG = [
    {
        version: "1.1.0",
        date: "2026-12-13",
        summary: "wallpapers, and a proper welcome",
        tag: "Prerelease",
        changes: [
            ["added", "a welcome popup the first time you open paroxysm, where you pick a wallpaper and a search engine"],
            ["added", "six wallpapers from unsplash; your tabs and address bar sit over them like tinted glass, and buttons take on their colors"],
            ["added", "a blur wallpaper switch and a strength slider in settings > appearance"],
            ["added", "photo credits for each wallpaper in the corner of home"],
            ["added", "a short tutorial after the welcome popup that shows you around; replay it from settings > about"],
            ["added", "search suggestions as you type in the address bar and on home, along with your matching pages, tabs and bookmarks"],
            ["improved", "with a wallpaper set, light or dark follows the picture, and each wallpaper's color shows by name in the accent list"],
            ["improved", "duckduckgo is the default search engine"],
            ["improved", "the forest accent color is now called jade"]
        ]
    },
    {
        version: "1.0.1",
        date: "2026-12-06",
        summary: "harder to block, and easier to read",
        tag: "Prerelease",
        changes: [
            ["added", "A new list of 93 servers, with the first 10 shown in Settings > Proxy and a Show more button for the rest"],
            ["fixed", "Every site failed with \"tls handshake eof\" because the old servers stopped opening sites"],
            ["improved", "paroxysm can load from six jsDelivr servers instead of three, and goes back to the one you used last"],
            ["improved", "Addresses of the sites you visit are scrambled inside paroxysm's own page addresses"],
            ["improved", "If every paroxysm server gets blocked, paroxysm still opens the copy you already have"],
            ["improved", "Updates come through the proxy server when the usual download servers are blocked"],
            ["removed", "The usage box on the AI page; AI settings now has its own button in the sidebar"]
        ]
    },
    {
        version: "1.0.0",
        date: "2026-11-23",
        summary: "the first prerelease",
        tag: "Prerelease",
        changes: [
            ["added", "paroxysm created"],
            ["improved", "Test"],
            ["fixed", "Test"],
            ["removed", "Test"]
        ]
    }
];

// short note above the timeline; empty string hides it
window.PAROXYSM_CHANGELOG_NOTE = "Music coming soon 👀👀";
