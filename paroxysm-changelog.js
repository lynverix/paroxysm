// changelog shown at paroxysm://changelog, newest first; kinds: added, improved, fixed, removed
window.PAROXYSM_CHANGELOG = [
    {
        version: "1.0.4",
        date: "2026-12-11",
        summary: "Disguise for the Google Script version.",
        changes: [
            ["added", "The Google Script version opens disguised when its link ends in ?tab=docs (or classroom, drive, canvas, khan, wikipedia, notion, github)"],
            ["improved", "The Google Script version shows the paroxysm logo while it finds a server"]
        ]
    },
    {
        version: "1.0.3",
        date: "2026-12-11",
        summary: "More ways in.",
        changes: [
            ["improved", "paroxysm can load from six jsDelivr servers instead of three, and goes back to the one you used last"],
            ["improved", "Updates come from the other servers, or GitHub, when one is blocked or doesn't answer"]
        ]
    },
    {
        version: "1.0.2",
        date: "2026-12-11",
        summary: "Sites load again.",
        changes: [
            ["fixed", "Every site failed with \"tls handshake eof\" because the old servers stopped opening sites"],
            ["improved", "A new list of 93 servers, with the first 10 shown in Settings > Proxy and a Show more button for the rest"],
            ["improved", "paroxysm checks that a server really opens sites, and skips the ones that don't"]
        ]
    },
    {
        version: "1.0.1",
        date: "2026-12-06",
        summary: "Harder to block, easier to read.",
        changes: [
            ["improved", "Addresses of the sites you visit are scrambled inside paroxysm's own page addresses"],
            ["improved", "If every paroxysm server gets blocked, paroxysm still opens the copy you already have"],
            ["improved", "Updates come through the proxy server when the usual download servers are blocked"],
            ["removed", "The usage box on the AI page; AI settings now has its own button in the sidebar"]
        ]
    },
    {
        version: "1.0.0",
        date: "2026-11-23",
        summary: "The first stable release.",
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
