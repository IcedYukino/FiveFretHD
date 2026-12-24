const SOURCE_NAMES = {
    festival: "Fortnite Festival",
    rb1: "Rock Band 1",
    rb2: "Rock Band 2",
    rb3: "Rock Band 3",
    rb4: "Rock Band 4",
    lego: "LEGO Rock Band",
    greenday: "Green Day: Rock Band",
    beatles: "The Beatles: Rock Band",
    rbn: "Rock Band Network",
    stagetour: "Stage Tour"
};

let songs = [];
let currentTab = "all";
let sortDirection = 1;
let lastRandomCard = null;

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&")
        .replace(/</g, "<")
        .replace(/>/g, ">")
        .replace(/"/g, """)
        .replace(/'/g, "'");
}

function normalizeGenreClass(genre) {
    return String(genre ?? "").toLowerCase().replace(/[^a-z]/g, "");
}

function parseSongsText(text, sourceKey) {
    const blocks = text.split(/\n\s*\n/);
    const parsed = [];

    for (const block of blocks) {
        const lines = block
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);

        if (!lines.length) continue;

        const entry = { source: sourceKey };
        for (const line of lines) {
            const idx = line.indexOf(":");
            if (idx === -1) continue;
            const key = line.slice(0, idx).trim().toLowerCase();
            const val = line.slice(idx + 1).trim();
            entry[key] = val;
        }

        if (entry.title || entry.artist) {
            parsed.push({
                title: entry.title || "Untitled",
                artist: entry.artist || "Unknown Artist",
                album: entry.album || "",
                genre: entry.genre || "",
                year: entry.year || "",
                charter: entry.charter || "",
                file: entry.file || "",
                cover: entry.cover || "",
                source: sourceKey
            });
        }
    }

    return parsed;
}

async function loadTab(tabKey) {
    currentTab = tabKey;
    document.querySelectorAll(".tabs [data-tab]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tab === tabKey);
    });

    const keys = tabKey === "all" ? Object.keys(SOURCE_NAMES) : [tabKey];
    const results = await Promise.all(
        keys.map(async (key) => {
            try {
                const res = await fetch(`./data/${key}/songs.txt`);
                if (!res.ok) return [];
                const text = await res.text();
                return parseSongsText(text, key);
            } catch {
                return [];
            }
        })
    );

    songs = results.flat();
    clearRandomHighlight();
    searchSongs();
}

function getVisibleSongs() {
    const query = (document.getElementById("search")?.value || "").trim().toLowerCase();
    if (!query) return songs;
    return songs.filter(
        (s) =>
            s.title.toLowerCase().includes(query) ||
            s.artist.toLowerCase().includes(query) ||
            s.album.toLowerCase().includes(query) ||
            s.genre.toLowerCase().includes(query)
    );
}

function searchSongs() {
    const filtered = getVisibleSongs();
    displaySongs(filtered);
    updateSongCount(filtered.length);
}

function sortSongs(type) {
    songs.sort((a, b) => {
        const av = (a[type] || "").toLowerCase();
        const bv = (b[type] || "").toLowerCase();
        return av.localeCompare(bv) * sortDirection;
    });
    sortDirection *= -1;
    searchSongs();
}

function updateSongCount(count) {
    const el = document.getElementById("song-count");
    if (!el) return;
    const label = SOURCE_NAMES[currentTab] || "All Sources";
    el.textContent = `${count} song${count === 1 ? "" : "s"} (${label})`;
}

function clearRandomHighlight() {
    if (lastRandomCard) {
        lastRandomCard.style.boxShadow = "";
        lastRandomCard = null;
    }
}

function pickRandomSong() {
    const visible = getVisibleSongs();
    if (!visible.length) return;

    clearRandomHighlight();
    const pick = visible[Math.floor(Math.random() * visible.length)];
    openSongInfo(pick);

    if (pick._cardEl) {
        pick._cardEl.style.boxShadow = "0 0 0 3px #e83382";
        lastRandomCard = pick._cardEl;
        pick._cardEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
}

function displaySongs(list) {
    const container = document.getElementById("songs") || document.getElementById("song-list");
    if (!container) return;

    container.innerHTML = "";
    lastRandomCard = null;

    for (const song of list) {
        const card = document.createElement("div");
        card.className = "song-card";

        const genreClass = normalizeGenreClass(song.genre);
        const coverSrc = song.cover ? escapeHtml(song.cover) : "";
        const coverHtml = coverSrc
            ? `<img class="cover" src="${coverSrc}" alt="${escapeHtml(song.title)}" loading="lazy">`
            : `<div class="cover cover-placeholder"></div>`;

        card.innerHTML = `
            ${coverHtml}
            <div class="meta">
                <div class="title">${escapeHtml(song.title)}</div>
                <div class="artist">${escapeHtml(song.artist)}</div>
                <div class="tags">
                    <span class="source-tag">${escapeHtml(SOURCE_NAMES[song.source] || song.source)}</span>
                    ${song.genre ? `<span class="genre-tag ${escapeHtml(genreClass)}">${escapeHtml(song.genre)}</span>` : ""}
                </div>
            </div>
        `;

        const img = card.querySelector("img.cover");
        if (img) {
            img.addEventListener("error", () => {
                img.style.display = "none";
            });
        }

        card.addEventListener("click", () => openSongInfo(song));
        song._cardEl = card;
        container.appendChild(card);
    }
}

function openSongInfo(song) {
    const modal = document.getElementById("info-modal");
    if (!modal) return;

    const setText = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val || "";
    };

    setText("info-title", song.title);
    setText("info-artist", song.artist);
    setText("info-album", song.album);
    setText("info-genre", song.genre);
    setText("info-year", song.year);
    setText("info-source", SOURCE_NAMES[song.source] || song.source);
    setText("info-file", song.file);

    // Intentionally left raw/unmodified per your request
    const charterEl = document.getElementById("info-charter");
    if (charterEl) {
        charterEl.innerHTML = song.charter || "";
    }

    const coverEl = document.getElementById("info-cover");
    if (coverEl) {
        coverEl.src = song.cover || "";
        coverEl.style.display = song.cover ? "" : "none";
    }

    modal.classList.add("open");
    modal.style.display = "block";
}

function closeSongInfo() {
    const modal = document.getElementById("info-modal");
    if (!modal) return;
    modal.classList.remove("open");
    modal.style.display = "none";
}

document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".tabs [data-tab]").forEach((btn) => {
        btn.addEventListener("click", () => loadTab(btn.dataset.tab));
    });

    const searchInput = document.getElementById("search");
    if (searchInput) {
        searchInput.addEventListener("input", searchSongs);
    }

    const randomBtn = document.getElementById("random-song");
    if (randomBtn) {
        randomBtn.addEventListener("click", pickRandomSong);
    }

    document.querySelectorAll("[data-sort]").forEach((btn) => {
        btn.addEventListener("click", () => sortSongs(btn.dataset.sort));
    });

    const closeBtn = document.getElementById("close-info");
    if (closeBtn) {
        closeBtn.addEventListener("click", closeSongInfo);
    }

    const initialTab = document.querySelector(".tabs [data-tab].active")?.dataset.tab || "all";
    loadTab(initialTab);
});
