// changelog shown at paroxysm://changelog, newest first; kinds: added, improved, fixed, removed; optional tags (array of labels) show as pills next to the version
window.PAROXYSM_CHANGELOG = [
    {
        version: "1.2.0",
        date: "2026-12-18",
        summary: "music, more ai models and a new layout",
        tags: ["Stable", "New features", "Bugfixes"],
        changes: [
            ["added", "a music page: search songs, albums and artists, play them in paroxysm and make your own playlists"],
            ["added", "a small player in the address bar that keeps the song going while you browse"],
            ["added", "gpt-6 luna, claude haiku 5.5, gpt-5.4 mini, mistral small and gemma 4 31b in the ai page, free like the rest"],
            ["improved", "the model picker shows those first and folds the other models under more models"],
            ["improved", "paroxysm's pages moved to a bar on the right: games, ai, music and settings at the bottom, changelog and about at the top"],
            ["improved", "the menu is shorter now that the pages have their own bar"],
            ["improved", "home shortcuts are round icons in a glass bar, with music added"],
            ["fixed", "the search engine list in settings showing up empty"],
            ["added", "a projects we use list in settings > about that credits the people whose projects paroxysm builds on"],
            ["improved", "paroxysm opens disguised as google classroom from the very first moment; turn it off in settings > cloaking and it remembers"],
            ["added", "arrows on the music page's rows so you can scroll them without holding shift"],
            ["improved", "the music page fades in like the rest of paroxysm, and the player and mini player icons are filled now"],
            ["improved", "a denser waveform behind the mini player"],
            ["fixed", "the now-playing cover in the music player is square and only shows once it has loaded"]
        ]
    },
    {
        version: "1.1.1",
        date: "2026-12-17",
        summary: "a free ai page, and smoother tabs",
        tags: ["Prerelease", "New features"],
        changes: [
            ["added", "lots more ai models, all free with no key or sign-in to set up"],
            ["improved", "the ai page picks a working provider for you and switches to a backup if one is busy"],
            ["improved", "the model picker shows each model with its logo and tags the ones that can read images"],
            ["improved", "the ai page spaces your messages out a little so it stays within the free model's rate limit"],
            ["added", "the usage box is back, with a limit of 100 messages a day"],
            ["removed", "api keys and the puter sign-in, so there's nothing to set up"],
            ["improved", "tabs slide in and out, the rest glide over to fill the gap, and switching between side and top tabs animates"],
            ["improved", "menus and buttons fade on hover instead of snapping"],
            ["removed", "some proxy servers from settings > proxy"]
        ]
    },
    {
        version: "1.1.0",
        date: "2026-12-13",
        summary: "wallpapers and a proper welcome",
        tags: ["Prerelease", "New features"],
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
        tags: ["Prerelease", "Bugfixes"],
        changes: [
            ["added", "a new list of 93 servers, with the first 10 shown in settings > proxy and a show more button for the rest"],
            ["fixed", "every site failed with \"tls handshake eof\" because the old servers stopped opening sites"],
            ["improved", "paroxysm can load from six jsdelivr servers instead of three, and goes back to the one you used last"],
            ["improved", "addresses of the sites you visit are scrambled inside paroxysm's own page addresses"],
            ["improved", "if every paroxysm server gets blocked, paroxysm still opens the copy you already have"],
            ["improved", "updates come through the proxy server when the usual download servers are blocked"],
            ["removed", "the usage box on the ai page; ai settings now has its own button in the sidebar"]
        ]
    },
    {
        version: "1.0.0",
        date: "2026-11-23",
        summary: "the first prerelease",
        tags: ["Prerelease"],
        changes: [
            ["added", "paroxysm created"],
            ["improved", "Test"],
            ["fixed", "Test"],
            ["removed", "Test"]
        ]
    }
];

// short note above the timeline; empty string hides it
window.PAROXYSM_CHANGELOG_NOTE = "";
