let allSongsCache = null;
let songs = [];
let visibleSongs = [];
let sortDirection = 1;
let lastRandomSongId = null;
let searchDebounceTimer = null;
let renderRafId = null;

const openDropdownIds = new Set();
const collator = new Intl.Collator(undefined, { sensitivity: "base" });

const VIRTUAL_OVERSCAN_ROWS = 2;
const FALLBACK_ROW_HEIGHT = 360;
const FALLBACK_CARD_WIDTH = 240;
const GRID_GAP = 16;

const DATA_SUBFOLDERS = [
    "rb1", "rb1dlc", "rb2", "rb2dlc", "rbn1",
    "acdc", "tbrb", "tbrbdlc", "lrb", "rb3", "rb3dlc",
    "rbn2", "rbb", "rb4", "rb4dlc", "rbr", "fnfestival", "stagetour"
];

const SONGS_TXT_FILENAME = "songs.txt";
const ALBUM_ART_DIR = "./assets/album";
const FALLBACK_COVER_URL = "./assets/album/null.png";

const SOURCE_NAMES = {
    "rb1": "Rock Band",
    "rb1dlc": "Rock Band DLC",
    "rb2": "Rock Band 2",
    "rb2dlc": "Rock Band 2 DLC",
    "acdc": "AC/DC LIVE: Rock Band",
    "rbn1": "Rock Band Network 1.0",
    "tbrb": "The Beatles: Rock Band",
    "tbrbdlc": "The Beatles: Rock Band DLC",
    "lrb": "LEGO Rock Band",
    "rb3": "Rock Band 3",
    "rb3dlc": "Rock Band 3 DLC",
    "rbn2": "Rock Band Network 2.0",
    "rbb": "Rock Band Blitz",
    "rb4": "Rock Band 4",
    "rb4dlc": "Rock Band 4 DLC",
    "rbr": "Rock Band Rivals",
    "fnfestival": "Fortnite Festival",
    "stagetour": "Stage Tour"
};

const RATING_NAMES = {
    "NR": "Not Rated",
    "FF": "Family Friendly",
    "SR": "Supervision Recommended",
    "M": "Mature"
};

const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
];

const DIFF_HTML_CACHE = (() => {
    const cache = new Map();
    cache.set("none", `<div class="no-part">NO PART</div>`);
    for (let level = 0; level <= 6; level++) {
        let bars = "";
        for (let i = 1; i <= 5; i++) {
            if (level === 6) bars += `<div class="diff red"></div>`;
            else if (i <= level) bars += `<div class="diff filled"></div>`;
            else bars += `<div class="diff"></div>`;
        }
        cache.set(level, `<div class="diff-row">${bars}</div>`);
    }
    return cache;
})();

function createDifficulty(level) {
    if (level === undefined || level === null || level === -1) {
        return DIFF_HTML_CACHE.get("none");
    }
    return DIFF_HTML_CACHE.get(level) ?? DIFF_HTML_CACHE.get("none");
}

function sanitizeArtworkPart(value) {
    return (value || "")
        .replace(/[\\/*?"<>|]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function resolveCoverUrl(entry, artist = "", album = "", title = "") {
    const rawCover = (entry.cover || entry.artwork || "").trim();
    if (rawCover) return rawCover;

    const cleanArtist = sanitizeArtworkPart(artist);
    const cleanAlbum = sanitizeArtworkPart(album);
    const cleanTitle = sanitizeArtworkPart(title);

    if (cleanArtist && cleanAlbum) {
        return `${ALBUM_ART_DIR}/${encodeURIComponent(`${cleanArtist} - ${cleanAlbum}`)}.png`;
    }
    if (cleanArtist && cleanTitle) {
        return `${ALBUM_ART_DIR}/${encodeURIComponent(`${cleanArtist} - ${cleanTitle}`)}.png`;
    }
    if (cleanTitle) {
        return `${ALBUM_ART_DIR}/${encodeURIComponent(cleanTitle)}.png`;
    }
    return FALLBACK_COVER_URL;
}

function applyCoverFallback(imgEl) {
    if (!imgEl) return;
    if (imgEl.dataset.fallbackApplied) return;
    imgEl.dataset.fallbackApplied = "true";
    imgEl.src = FALLBACK_COVER_URL;
}

window.addEventListener("DOMContentLoaded", async () => {
    setupControls();
    setupVirtualScrollObservers();
    await loadSongs("all");
});

function formatReleaseDate(date) {
    if (!date) return "";
    const parts = date.split(date.includes("/") ? "/" : "-");
    if (parts.length !== 3) return date;

    const year = parts[0];
    const month = MONTHS[parseInt(parts[1], 10) - 1];
    const dayNum = parseInt(parts[2], 10);
    if (!month) return date;

    let suffix = "th";
    if (dayNum % 10 === 1 && dayNum !== 11) suffix = "st";
    else if (dayNum % 10 === 2 && dayNum !== 12) suffix = "nd";
    else if (dayNum % 10 === 3 && dayNum !== 13) suffix = "rd";

    return `${month} ${dayNum}${suffix}, ${year}`;
}

function parseSongEntries(text) {
    return text
        .split(/^\s*(?:---|===)\s*$/m)
        .map(parseIni)
        .filter((entry) => Object.keys(entry).length > 0);
}

function parseOptionalInt(val) {
    if (val === undefined || val === null || val === "") return undefined;
    const n = parseInt(val, 10);
    return Number.isNaN(n) ? undefined : n;
}

function mapRatingCode(rawRating) {
    if (rawRating == "1" || rawRating === 1) return "FF";
    if (rawRating == "2" || rawRating === 2) return "SR";
    if (rawRating == "3" || rawRating === 3) return "M";
    return "NR";
}

async function fetchAllSongs(forceRefresh = false) {
    if (allSongsCache && !forceRefresh) return allSongsCache;

    let seq = 0;

    const results = await Promise.allSettled(
        DATA_SUBFOLDERS.map(async (subfolder) => {
            const res = await fetch(`./data/${encodeURIComponent(subfolder)}/${SONGS_TXT_FILENAME}`);
            if (!res.ok) return [];

            const entries = parseSongEntries(await res.text());
            const parsed = [];

            for (const entry of entries) {
                const title = entry.name || entry.title;
                if (!title) continue;

                const artist = entry.artist || "Unknown Artist";
                const album = entry.album || "";
                const genre = entry.genre || "";
                const category = entry.icon || entry.category || subfolder;
                const harm = parseInt(entry.harm, 10) || 1;

                parsed.push({
                    id: `${subfolder}:${seq++}`,
                    title,
                    artist,
                    album,
                    titleLower: title.toLowerCase(),
                    artistLower: artist.toLowerCase(),
                    genreClass: genre.toLowerCase().replace(/[^a-z]/g, ""),
                    year: entry.year || "",
                    release: entry.date_released || entry.release || "",
                    genre,
                    charter: entry.charter || entry.frets || "",
                    rating: mapRatingCode(entry.rating),
                    category,
                    master: entry.master !== "False",
                    file: entry.download || entry.file || "#",
                    harm,
                    vocalsImg: `./assets/vocals${harm > 1 ? harm : ""}.png`,
                    cover: resolveCoverUrl(entry, artist, album, title),
                    difficulty: {
                        guitar: parseOptionalInt(entry.diff_guitar),
                        bass: parseOptionalInt(entry.diff_bass),
                        drums: parseOptionalInt(entry.diff_drums),
                        proguitar: parseOptionalInt(entry.diff_real_guitar ?? entry.diff_guitar_real),
                        probass: parseOptionalInt(entry.diff_real_bass ?? entry.diff_bass_real),
                        keys: parseOptionalInt(entry.diff_keys),
                        prokeys: parseOptionalInt(entry.diff_real_keys ?? entry.diff_keys_real),
                        vocals: parseOptionalInt(entry.diff_vocals),
                        band: parseOptionalInt(entry.diff_band)
                    }
                });
            }

            return parsed;
        })
    );

    allSongsCache = results
        .filter((r) => r.status === "fulfilled")
        .flatMap((r) => r.value);

    return allSongsCache;
}

function updateSongCount(count) {
    const counter = document.getElementById("song-count");
    if (counter) counter.innerText = `${count} songs`;
}

async function loadSongs(tab, forceRefresh = false) {
    try {
        const loadedSongs = await fetchAllSongs(forceRefresh);

        if (tab === "all") {
            songs = [...loadedSongs];
        } else {
            const target = tab.toLowerCase();
            songs = loadedSongs.filter(
                (song) => song.category && song.category.toLowerCase() === target
            );
        }

        sortDirection = 1;
        songs.sort((a, b) => collator.compare(a.title, b.title));
        lastRandomSongId = null;
        openDropdownIds.clear();
        applySearchAndRender(true);
    } catch (err) {
        console.warn("Error loading songs from text files", err);
    }
}

function parseIni(text) {
    const result = {};
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith(";") || line.startsWith("#") || (line.startsWith("[") && line.endsWith("]"))) {
            continue;
        }
        const eqIndex = line.indexOf("=");
        if (eqIndex !== -1) {
            const key = line.substring(0, eqIndex).trim().toLowerCase();
            const value = line.substring(eqIndex + 1).trim();
            if (value !== "") result[key] = value;
        }
    }
    return result;
}

function getGridMetrics(grid) {
    const style = getComputedStyle(grid);
    const width = grid.clientWidth || document.documentElement.clientWidth;
    const gap = parseFloat(style.columnGap || style.gap) || GRID_GAP;

    const templateCols = style.gridTemplateColumns;
    let columns = 1;
    if (templateCols && templateCols !== "none") {
        const tracks = templateCols.split(" ").filter(Boolean);
        columns = Math.max(1, tracks.length);
    } else {
        columns = Math.max(1, Math.floor((width + gap) / (FALLBACK_CARD_WIDTH + gap)));
    }

    const firstCard = grid.querySelector(".song");
    const rowHeight = firstCard
        ? Math.max(180, Math.round(firstCard.getBoundingClientRect().height + gap))
        : FALLBACK_ROW_HEIGHT;

    return { columns, rowHeight, gap };
}

function buildSongCard(song) {
    const card = document.createElement("div");
    card.className = `song ${song.category || ""}`;
    card.dataset.songId = song.id;

    const rating = song.rating || "NR";
    const coverTag = song.master === false ? `<div class="cover-tag">COVER</div>` : "";
    const file = song.file || "#";
    const isDropdownOpen = openDropdownIds.has(song.id);
    const isRandom = lastRandomSongId === song.id;

    if (isRandom) {
        card.style.boxShadow = "0 0 25px #0aa3ff";
    }

    card.innerHTML = `
<div class="cover-container">
<img class="song-cover" src="${song.cover}" alt="${song.title} album cover" loading="lazy" decoding="async">
${coverTag}
</div>
<h3><a class="song-download" href="${file}" download>${song.title}</a></h3>
<p>${song.artist}</p>
<div class="genre-row">
${song.category ? `<img class="source-icon" src="./assets/${song.category}.png" alt="${song.category}" loading="lazy" decoding="async">` : ""}
<span class="genre-tag ${song.genreClass}">${song.genre || ""}</span>
<span class="song-rating ${rating}">${rating}</span>
</div>
<div class="difficulty-dropdown${isDropdownOpen ? " open" : ""}">
<div class="instrument"><img class="instrument-icon" src="./assets/guitar.png" alt="Guitar" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.guitar)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/proguitar.png" alt="Pro Guitar" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.proguitar)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/bass.png" alt="Bass" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.bass)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/probass.png" alt="Pro Bass" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.probass)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/drums.png" alt="Drums" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.drums)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/keys.png" alt="Keys" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.keys)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/prokeys.png" alt="Pro Keys" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.prokeys)}</div>
<div class="instrument"><img class="instrument-icon" src="${song.vocalsImg}" alt="Vocals" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.vocals)}</div>
<div class="more-info-row"><button class="more-info-btn" type="button">More Info</button></div>
</div>
`;

    return card;
}

function renderVirtualGrid() {
    renderRafId = null;
    const grid = document.getElementById("song-grid");
    if (!grid) return;

    const total = visibleSongs.length;
    if (total === 0) {
        grid.style.paddingTop = "0px";
        grid.style.paddingBottom = "0px";
        grid.replaceChildren();
        return;
    }

    const { columns, rowHeight } = getGridMetrics(grid);
    const totalRows = Math.ceil(total / columns);

    const gridRect = grid.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const gridTopInDoc = window.scrollY + gridRect.top;
    const visibleTop = Math.max(0, window.scrollY - gridTopInDoc);
    const visibleBottom = Math.max(0, window.scrollY + viewportHeight - gridTopInDoc);

    const startRow = Math.max(0, Math.floor(visibleTop / rowHeight) - VIRTUAL_OVERSCAN_ROWS);
    const endRow = Math.min(totalRows - 1, Math.ceil(visibleBottom / rowHeight) + VIRTUAL_OVERSCAN_ROWS);

    const startIdx = startRow * columns;
    const endIdx = Math.min(total, (endRow + 1) * columns);

    const topPadding = startRow * rowHeight;
    const bottomPadding = Math.max(0, (totalRows - endRow - 1) * rowHeight);

    grid.style.paddingTop = `${topPadding}px`;
    grid.style.paddingBottom = `${bottomPadding}px`;

    const fragment = document.createDocumentFragment();
    for (let i = startIdx; i < endIdx; i++) {
        fragment.appendChild(buildSongCard(visibleSongs[i]));
    }

    grid.replaceChildren(fragment);
}

function scheduleVirtualRender() {
    if (renderRafId !== null) return;
    renderRafId = requestAnimationFrame(renderVirtualGrid);
}

function setupVirtualScrollObservers() {
    const grid = document.getElementById("song-grid");
    if (!grid) return;

    grid.addEventListener("error", (e) => {
        const target = e.target;
        if (target && target.matches("img.song-cover")) {
            applyCoverFallback(target);
        }
    }, true);

    grid.addEventListener("click", (e) => {
        const card = e.target.closest(".song");
        if (!card || !grid.contains(card)) return;

        const songId = card.dataset.songId;
        const song = visibleSongs.find((s) => s.id === songId);
        if (!song) return;

        if (e.target.closest(".song-download")) return;

        const infoBtn = e.target.closest(".more-info-btn");
        if (infoBtn) {
            openSongInfo(song);
            return;
        }

        const dropdown = card.querySelector(".difficulty-dropdown");
        if (dropdown) {
            const isOpen = dropdown.classList.toggle("open");
            if (isOpen) openDropdownIds.add(song.id);
            else openDropdownIds.delete(song.id);
        }
    });

    window.addEventListener("scroll", scheduleVirtualRender, { passive: true });
    window.addEventListener("resize", scheduleVirtualRender, { passive: true });

    if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(scheduleVirtualRender);
        observer.observe(grid);
    }
}

function displaySongs(songList) {
    visibleSongs = songList;
    renderVirtualGrid();
}

function openSongInfo(song) {
    const overlay = document.getElementById("song-info-overlay");
    if (!overlay) return;
    const rating = song.rating || "NR";

    const infoCover = document.getElementById("info-cover");
    if (infoCover) {
        delete infoCover.dataset.fallbackApplied;
        infoCover.onerror = () => applyCoverFallback(infoCover);
        infoCover.src = song.cover;
        infoCover.alt = `${song.title} album cover`;
    }

    document.getElementById("info-title").innerText = song.title || "";
    document.getElementById("info-artist").innerText = song.artist || "";
    document.getElementById("info-album").innerText = song.album || "";
    document.getElementById("info-year").innerText = song.year || "";
    document.getElementById("info-release").innerText = formatReleaseDate(song.release);

    document.getElementById("info-genre").innerHTML = `<span class="genre-tag ${song.genreClass}">${song.genre || ""}</span>`;

    const sourceName = SOURCE_NAMES[song.category] || song.category || "";
    document.getElementById("info-source").innerHTML = `
<span class="source-row">
  ${song.category ? `<img class="source-icon" src="./assets/${song.category}.png" alt="${sourceName}">` : ""}
  <span>${sourceName}</span>
</span>`;

    const ratingText = RATING_NAMES[rating] || rating;
    document.getElementById("info-rating").innerHTML = `<span class="song-rating ${rating}">${ratingText}</span>`;

    document.getElementById("info-charter").innerHTML = song.charter
        ? song.charter
        : `<span style="color:#0aa3ff">Harmonix</span>`;

    document.getElementById("info-guitar").innerHTML = createDifficulty(song.difficulty?.guitar);
    document.getElementById("info-bass").innerHTML = createDifficulty(song.difficulty?.bass);
    document.getElementById("info-drums").innerHTML = createDifficulty(song.difficulty?.drums);
    document.getElementById("info-proguitar").innerHTML = createDifficulty(song.difficulty?.proguitar);
    document.getElementById("info-probass").innerHTML = createDifficulty(song.difficulty?.probass);
    document.getElementById("info-keys").innerHTML = createDifficulty(song.difficulty?.keys);
    document.getElementById("info-prokeys").innerHTML = createDifficulty(song.difficulty?.prokeys);

    const vocalsIcon = document.getElementById("info-vocals-icon");
    if (vocalsIcon) vocalsIcon.src = song.vocalsImg;

    const vocalsBars = document.getElementById("info-vocals-bars");
    if (vocalsBars) vocalsBars.innerHTML = createDifficulty(song.difficulty?.vocals);

    const bandBars = document.getElementById("info-band-bars");
    if (bandBars) bandBars.innerHTML = createDifficulty(song.difficulty?.band);

    const downloadLink = document.getElementById("info-download");
    if (downloadLink) {
        const href = (song.file || "#").trim();
        const hasLink = /^(https?:\/\/|\/|\.\/|\.\.\/)/i.test(href) && !/^link\s*here$/i.test(href);
        downloadLink.href = hasLink ? href : "#";
        downloadLink.classList.toggle("is-disabled", !hasLink);
        downloadLink.setAttribute("aria-disabled", String(!hasLink));
        if (hasLink) downloadLink.setAttribute("download", "");
        else downloadLink.removeAttribute("download");
    }

    overlay.classList.add("open");
}

function closeSongInfo() {
    const overlay = document.getElementById("song-info-overlay");
    if (overlay) overlay.classList.remove("open");
}

function setupControls() {
    const overlay = document.getElementById("song-info-overlay");
    if (overlay) {
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) closeSongInfo();
        });
    }

    const closeBtn = document.getElementById("close-info");
    if (closeBtn) closeBtn.addEventListener("click", closeSongInfo);

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") closeSongInfo();
    });

    const searchInput = document.getElementById("search");
    if (searchInput) {
        searchInput.addEventListener("input", () => {
            clearTimeout(searchDebounceTimer);
            searchDebounceTimer = setTimeout(() => applySearchAndRender(false), 100);
        });
    }

    document.querySelectorAll(".sort-buttons button[data-sort]").forEach((btn) => {
        btn.addEventListener("click", () => sortSongs(btn.dataset.sort));
    });

    document.querySelectorAll(".tabs .tab[data-tab]").forEach((btn) => {
        btn.addEventListener("click", () => switchTab(btn.dataset.tab, btn));
    });

    const randomBtn = document.getElementById("randomSong");
    if (randomBtn) {
        randomBtn.addEventListener("click", () => {
            if (visibleSongs.length === 0) return;

            const index = Math.floor(Math.random() * visibleSongs.length);
            const random = visibleSongs[index];
            lastRandomSongId = random.id;
            openDropdownIds.add(random.id);

            const grid = document.getElementById("song-grid");
            if (grid) {
                const { columns, rowHeight } = getGridMetrics(grid);
                const targetRow = Math.floor(index / columns);
                const gridTopInDoc = window.scrollY + grid.getBoundingClientRect().top;
                const targetY = Math.max(0, gridTopInDoc + targetRow * rowHeight - 120);
                window.scrollTo({ top: targetY, behavior: "smooth" });
            }

            renderVirtualGrid();
        });
    }
}

function getFilteredSongs() {
    const query = (document.getElementById("search")?.value || "").trim().toLowerCase();
    if (!query) return songs;
    return songs.filter(
        (song) => song.titleLower.includes(query) || song.artistLower.includes(query)
    );
}

function applySearchAndRender(resetScroll = false) {
    const filtered = getFilteredSongs();
    updateSongCount(filtered.length);

    if (resetScroll) {
        window.scrollTo({ top: 0, behavior: "instant" });
    }

    displaySongs(filtered);
}

function searchSongs() {
    applySearchAndRender(false);
}

function sortSongs(type) {
    songs.sort((a, b) => collator.compare(a[type] || "", b[type] || "") * sortDirection);
    sortDirection *= -1;
    applySearchAndRender(false);
}

async function switchTab(tab, button) {
    document.querySelectorAll(".tabs .tab").forEach((btn) => btn.classList.remove("active"));
    if (button) button.classList.add("active");
    await loadSongs(tab);
}
