let allSongsCache = null;
let songs = [];
let sortDirection = 1;
let lastSortType = null;

const GITHUB_USER = "IcedYukino";
const GITHUB_REPO = "FiveFretHD";
const UPDATES_FOLDER = "updates";
const INBOX_STORAGE_KEY = "ffhd_seen_updates";
let inboxFiles = [];
let activeInboxFilename = null;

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

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&")
        .replace(/</g, "<")
        .replace(/>/g, ">")
        .replace(/"/g, """)
        .replace(/'/g, "'");
}

function formatCharterHtml(rawCharter) {
    const text = String(rawCharter || "").trim();
    if (!text) return `<span style="color:#0aa3ff">Harmonix</span>`;

    const colorTagRegex = /<\/?color(?:\s*=\s*["']?([^"'>\s]+)["']?)?>/gi;
    let result = "";
    let lastIndex = 0;
    const openColors = [];

    for (const match of text.matchAll(colorTagRegex)) {
        const index = match.index ?? 0;
        result += escapeHtml(text.slice(lastIndex, index));

        const fullTag = match[0];
        const isClosing = fullTag.startsWith("</");

        if (!isClosing) {
            const rawColor = (match[1] || "").trim();
            const safeColor = /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(rawColor) ? rawColor : "#0aa3ff";
            openColors.push(safeColor);
            result += `<span style="color:${safeColor}">`;
        } else if (openColors.length > 0) {
            openColors.pop();
            result += "</span>";
        }

        lastIndex = index + fullTag.length;
    }

    result += escapeHtml(text.slice(lastIndex));
    while (openColors.length > 0) {
        openColors.pop();
        result += "</span>";
    }

    return result;
}

function stripDiacritics(value) {
    return String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

function sanitizeArtworkPart(value, { stripPunctuation = false, asciiOnly = false } = {}) {
    let out = String(value || "").normalize("NFC");

    if (asciiOnly) {
        out = stripDiacritics(out).replace(/[^\x20-\x7E]/g, "");
    }

    // Windows-forbidden chars (including ':') + control chars
    out = out.replace(/[\\/:*?"<>|\u0000-\u001F]/g, "");

    if (stripPunctuation) {
        out = out
            .replace(/[’‘`]/g, "'")
            .replace(/[“”]/g, '"')
            .replace(/['"(),.!?&]/g, "");
    }

    return out.replace(/\s+/g, " ").trim();
}

function buildCoverCandidates(artist = "", album = "", title = "") {
    const candidates = [];
    const combos = [
        [artist, album],
        [artist, title],
        ["", title]
    ];

    const modes = [
        { stripPunctuation: false, asciiOnly: false },
        { stripPunctuation: true, asciiOnly: false },
        { stripPunctuation: true, asciiOnly: true }
    ];

    for (const [rawArtist, rawPart] of combos) {
        for (const mode of modes) {
            const a = sanitizeArtworkPart(rawArtist, mode);
            const p = sanitizeArtworkPart(rawPart, mode);
            const label = rawArtist ? (p ? `${a} - ${p}` : "") : p;
            if (!label) continue;

            const url = `${ALBUM_ART_DIR}/${encodeURIComponent(label)}.png`;
            if (!candidates.includes(url)) candidates.push(url);
        }
    }

    return candidates;
}

function resolveCoverUrl(entry, artist = "", album = "", title = "", candidates = []) {
    const rawCover = (entry.cover || entry.artwork || "").trim();
    if (rawCover) return rawCover;
    return candidates[0] || FALLBACK_COVER_URL;
}

function applyCoverFallback(imgEl, candidates = []) {
    if (!imgEl) return;

    const list = Array.isArray(candidates) ? candidates : [];
    imgEl.dataset.coverCandidates = JSON.stringify(list);
    imgEl.dataset.coverIndex = "0";
    delete imgEl.dataset.fallbackApplied;

    imgEl.onerror = () => {
        let queue = [];
        try {
            queue = JSON.parse(imgEl.dataset.coverCandidates || "[]");
        } catch {
            queue = [];
        }

        let idx = parseInt(imgEl.dataset.coverIndex || "0", 10) + 1;
        while (idx < queue.length && queue[idx] === imgEl.currentSrc) {
            idx++;
        }

        if (idx < queue.length) {
            imgEl.dataset.coverIndex = String(idx);
            imgEl.src = queue[idx];
            return;
        }

        if (imgEl.dataset.fallbackApplied) return;
        imgEl.dataset.fallbackApplied = "true";
        imgEl.src = FALLBACK_COVER_URL;
    };
}

window.addEventListener("DOMContentLoaded", async () => {
    setupControls();
    await loadSongs("all");
    checkInboxUpdates();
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

function hasCoverTag(rawTags) {
    if (!rawTags) return false;
    return String(rawTags)
        .split(/[,;]/)
        .map((tag) => tag.trim().toLowerCase())
        .includes("cover");
}

async function fetchAllSongs(forceRefresh = false) {
    if (allSongsCache && !forceRefresh) return allSongsCache;

    const failures = [];

    const results = await Promise.allSettled(
        DATA_SUBFOLDERS.map(async (subfolder) => {
            const url = `./data/${encodeURIComponent(subfolder)}/${SONGS_TXT_FILENAME}`;
            let res;
            try {
                res = await fetch(url);
            } catch (err) {
                failures.push(`${subfolder}: ${err.message || "fetch failed"}`);
                return [];
            }

            if (!res.ok) {
                failures.push(`${subfolder}: HTTP ${res.status}`);
                return [];
            }

            const rawText = (await res.text()).replace(/^\uFEFF/, "");
            const entries = parseSongEntries(rawText);
            const parsed = [];

            for (const entry of entries) {
                const title = entry.name || entry.title;
                if (!title) continue;

                const artist = entry.artist || "Unknown Artist";
                const album = entry.album || "";
                const coverCandidates = buildCoverCandidates(artist, album, title);

                parsed.push({
                    title,
                    artist,
                    album,
                    year: entry.year || "",
                    release: entry.date_released || entry.release || "",
                    genre: entry.genre || "",
                    charter: entry.charter || entry.frets || "",
                    rating: mapRatingCode(entry.rating),
                    category: entry.icon || entry.category || subfolder,
                    master: entry.master !== "False",
                    isCover: hasCoverTag(entry.tags),
                    file: entry.download || entry.file || "#",
                    harm: parseInt(entry.harm, 10) || 1,
                    cover: resolveCoverUrl(entry, artist, album, title, coverCandidates),
                    coverCandidates,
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

    const loaded = results
        .filter((r) => r.status === "fulfilled")
        .flatMap((r) => r.value);

    window.__ffhdFetchFailures = failures;

    if (loaded.length > 0 || forceRefresh) {
        allSongsCache = loaded;
    }

    return loaded;
}

function updateSongCount(count) {
    const counter = document.getElementById("song-count");
    if (counter) counter.innerText = `${count} songs`;
}

async function loadSongs(tab, forceRefresh = false) {
    const grid = document.getElementById("song-grid");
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
        lastSortType = null;
        songs.sort((a, b) => a.title.localeCompare(b.title));
        displaySongs(songs);
        updateSongCount(songs.length);

        if (songs.length === 0 && grid) {
            const sampleFailures = (window.__ffhdFetchFailures || []).slice(0, 5).join(" | ");
            grid.innerHTML = `<p class="empty-state">No songs loaded. ${escapeHtml(sampleFailures || "Check ./data/<subfolder>/songs.txt paths.")}</p>`;
        }
    } catch (err) {
        console.error("Error loading songs from text files", err);
        updateSongCount(0);
        if (grid) {
            grid.innerHTML = `<p class="empty-state">Error loading songs: ${escapeHtml(err.message || String(err))}</p>`;
        }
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

function displaySongs(songList) {
    const grid = document.getElementById("song-grid");
    if (!grid) return;

    const fragment = document.createDocumentFragment();

    songList.forEach((song) => {
        const card = document.createElement("div");
        card.className = `song ${song.category || ""}`;

        const rating = song.rating || "NR";
        const coverTag = song.isCover ? `<div class="cover-tag">COVER</div>` : "";
        const file = song.file || "#";
        const vocalsImg = `./assets/vocals${song.harm && song.harm > 1 ? song.harm : ""}.png`;
        const genreClass = song.genre?.toLowerCase().replace(/[^a-z]/g, "") || "";

        card.innerHTML = `
<div class="cover-container">
<img class="song-cover" src="${song.cover}" alt="${escapeHtml(song.title)} album cover" loading="lazy" decoding="async">
${coverTag}
</div>
<h3><a class="song-download" href="${escapeHtml(file)}" download>${escapeHtml(song.title)}</a></h3>
<p>${escapeHtml(song.artist)}</p>
<div class="genre-row">
${song.category ? `<img class="source-icon" src="./assets/${encodeURIComponent(song.category)}.png" alt="${escapeHtml(song.category)}" loading="lazy" decoding="async">` : ""}
<span class="genre-tag ${genreClass}">${escapeHtml(song.genre || "")}</span>
<span class="song-rating ${rating}">${rating}</span>
</div>
<div class="difficulty-dropdown">
<div class="instrument"><img class="instrument-icon" src="./assets/guitar.png" alt="Guitar" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.guitar)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/proguitar.png" alt="Pro Guitar" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.proguitar)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/bass.png" alt="Bass" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.bass)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/probass.png" alt="Pro Bass" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.probass)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/drums.png" alt="Drums" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.drums)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/keys.png" alt="Keys" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.keys)}</div>
<div class="instrument"><img class="instrument-icon" src="./assets/prokeys.png" alt="Pro Keys" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.prokeys)}</div>
<div class="instrument"><img class="instrument-icon" src="${vocalsImg}" alt="Vocals" loading="lazy" decoding="async">${createDifficulty(song.difficulty?.vocals)}</div>
<div class="more-info-row"><button class="more-info-btn" type="button">More Info</button></div>
</div>
`;

        applyCoverFallback(card.querySelector(".song-cover"), song.coverCandidates);

        const downloadLink = card.querySelector(".song-download");
        downloadLink.addEventListener("click", (e) => e.stopPropagation());

        const dropdown = card.querySelector(".difficulty-dropdown");
        card.addEventListener("click", () => dropdown.classList.toggle("open"));

        const infoBtn = card.querySelector(".more-info-btn");
        infoBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            openSongInfo(song);
        });

        song._cardEl = card;
        fragment.appendChild(card);
    });

    grid.replaceChildren(fragment);
}

function createDifficulty(level) {
    if (level === undefined || level === null || level === -1) {
        return `<div class="no-part">NO PART</div>`;
    }

    let bars = "";
    for (let i = 1; i <= 5; i++) {
        if (level === 6) bars += `<div class="diff red"></div>`;
        else if (i <= level) bars += `<div class="diff filled"></div>`;
        else bars += `<div class="diff"></div>`;
    }
    return `<div class="diff-row">${bars}</div>`;
}

function openSongInfo(song) {
    const overlay = document.getElementById("song-info-overlay");
    if (!overlay) return;
    const rating = song.rating || "NR";

    const infoCover = document.getElementById("info-cover");
    if (infoCover) {
        delete infoCover.dataset.fallbackApplied;
        applyCoverFallback(infoCover, song.coverCandidates);
        infoCover.src = song.cover;
        infoCover.alt = `${song.title} album cover`;
    }

    document.getElementById("info-title").innerText = song.title || "";
    document.getElementById("info-artist").innerText = song.artist || "";
    document.getElementById("info-album").innerText = song.album || "";
    document.getElementById("info-year").innerText = song.year || "";
    document.getElementById("info-release").innerText = formatReleaseDate(song.release);

    const genreClass = song.genre?.toLowerCase().replace(/[^a-z]/g, "") || "";
    document.getElementById("info-genre").innerHTML = `<span class="genre-tag ${genreClass}">${escapeHtml(song.genre || "")}</span>`;

    const sourceName = SOURCE_NAMES[song.category] || song.category || "";
    document.getElementById("info-source").innerHTML = `
<span class="source-row">
  ${song.category ? `<img class="source-icon" src="./assets/${encodeURIComponent(song.category)}.png" alt="${escapeHtml(sourceName)}">` : ""}
  <span>${escapeHtml(sourceName)}</span>
</span>`;

    const ratingText = RATING_NAMES[rating] || rating;
    document.getElementById("info-rating").innerHTML = `<span class="song-rating ${rating}">${escapeHtml(ratingText)}</span>`;

    document.getElementById("info-charter").innerHTML = formatCharterHtml(song.charter);

    document.getElementById("info-guitar").innerHTML = createDifficulty(song.difficulty?.guitar);
    document.getElementById("info-bass").innerHTML = createDifficulty(song.difficulty?.bass);
    document.getElementById("info-drums").innerHTML = createDifficulty(song.difficulty?.drums);
    document.getElementById("info-proguitar").innerHTML = createDifficulty(song.difficulty?.proguitar);
    document.getElementById("info-probass").innerHTML = createDifficulty(song.difficulty?.probass);
    document.getElementById("info-keys").innerHTML = createDifficulty(song.difficulty?.keys);
    document.getElementById("info-prokeys").innerHTML = createDifficulty(song.difficulty?.prokeys);

    const vocalsImg = `./assets/vocals${song.harm && song.harm > 1 ? song.harm : ""}.png`;
    const vocalsIcon = document.getElementById("info-vocals-icon");
    if (vocalsIcon) vocalsIcon.src = vocalsImg;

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
    if (searchInput) searchInput.addEventListener("input", searchSongs);

    document.querySelectorAll(".sort-buttons button[data-sort]").forEach((btn) => {
        btn.addEventListener("click", () => sortSongs(btn.dataset.sort));
    });

    document.querySelectorAll(".tabs .tab[data-tab]").forEach((btn) => {
        btn.addEventListener("click", () => switchTab(btn.dataset.tab, btn));
    });

    const randomBtn = document.getElementById("randomSong");
    if (randomBtn) {
        randomBtn.addEventListener("click", () => {
            if (songs.length === 0) return;
            const random = songs[Math.floor(Math.random() * songs.length)];
            const card = random._cardEl;
            if (!card) return;

            card.scrollIntoView({ behavior: "smooth", block: "center" });
            card.style.boxShadow = "0 0 25px #0aa3ff";
            const dropdown = card.querySelector(".difficulty-dropdown");
            if (dropdown) dropdown.classList.add("open");
        });
    }

    const markAllBtn = document.getElementById("mark-all-read");
    if (markAllBtn) {
        markAllBtn.addEventListener("click", () => {
            const allNames = inboxFiles.map((f) => f.name);
            localStorage.setItem(INBOX_STORAGE_KEY, JSON.stringify(allNames));
            updateInboxBadge(0);
            renderInboxList(allNames);
        });
    }
}

function searchSongs() {
    const input = document.getElementById("search").value.toLowerCase();
    const filtered = songs.filter((song) =>
        song.title.toLowerCase().includes(input) ||
        song.artist.toLowerCase().includes(input)
    );
    displaySongs(filtered);
    updateSongCount(filtered.length);
}

function getDecadeValue(song) {
    const match = String(song.year || "").match(/\d{4}/);
    if (!match) return -1;
    const year = parseInt(match[0], 10);
    return Math.floor(year / 10) * 10;
}

function sortSongs(type) {
    if (lastSortType !== type) {
        sortDirection = 1;
        lastSortType = type;
    }

    songs.sort((a, b) => {
        let cmp = 0;

        if (type === "decade") {
            const decA = getDecadeValue(a);
            const decB = getDecadeValue(b);
            if (decA !== decB) {
                cmp = decA - decB;
            } else {
                cmp = (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" });
            }
        } else {
            const A = (a[type] || "").toLowerCase();
            const B = (b[type] || "").toLowerCase();
            if (A < B) cmp = -1;
            else if (A > B) cmp = 1;
            else cmp = (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" });
        }

        return cmp * sortDirection;
    });

    displaySongs(songs);
    sortDirection *= -1;
}

async function switchTab(tab, button) {
    document.querySelectorAll(".tabs .tab").forEach((btn) => btn.classList.remove("active"));
    if (button) button.classList.add("active");

    const grid = document.getElementById("song-grid");
    const inboxView = document.getElementById("inbox-view");
    const counter = document.getElementById("song-count");

    if (tab === "inbox") {
        if (grid) grid.classList.add("hidden");
        if (inboxView) inboxView.classList.remove("hidden");
        if (counter) counter.innerText = `${inboxFiles.length} updates`;
        await checkInboxUpdates();
        return;
    }

    if (inboxView) inboxView.classList.add("hidden");
    if (grid) grid.classList.remove("hidden");
    await loadSongs(tab);
}

/* ---------- Inbox / GitHub Updates ---------- */

function getSeenUpdates() {
    try {
        return JSON.parse(localStorage.getItem(INBOX_STORAGE_KEY) || "[]");
    } catch {
        return [];
    }
}

function markUpdateSeen(filename) {
    const seen = getSeenUpdates();
    if (!seen.includes(filename)) {
        seen.push(filename);
        localStorage.setItem(INBOX_STORAGE_KEY, JSON.stringify(seen));
    }
    const unreadCount = inboxFiles.filter((f) => !seen.includes(f.name)).length;
    updateInboxBadge(unreadCount);
}

function updateInboxBadge(count) {
    const badge = document.getElementById("inbox-badge");
    if (!badge) return;
    if (count > 0) {
        badge.innerText = count > 99 ? "99+" : count;
        badge.classList.remove("hidden");
    } else {
        badge.classList.add("hidden");
    }
}

function parseUpdateFilename(filename) {
    const clean = filename.replace(/\.txt$/i, "");
    const match = clean.match(/^(\d{4}-\d{2}-\d{2})[-_\s]+(.+)$/);

    if (match) {
        return {
            date: formatReleaseDate(match[1]),
            title: match[2]
                .replace(/[-_]+/g, " ")
                .replace(/\b\w/g, (c) => c.toUpperCase())
        };
    }

    return {
        date: "",
        title: clean.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
    };
}

function formatUpdateTitle(filename) {
    const parsed = parseUpdateFilename(filename);
    return parsed.date ? `${parsed.title} — ${parsed.date}` : parsed.title;
}

async function checkInboxUpdates() {
    const apiUrl = `https://api.github.com/repos/${GITHUB_USER}/${GITHUB_REPO}/contents/${UPDATES_FOLDER}`;
    try {
        const res = await fetch(apiUrl);
        if (!res.ok) {
            renderInboxEmpty("No updates folder found yet.");
            return;
        }
        const files = await res.json();
        if (!Array.isArray(files)) return;

        inboxFiles = files
            .filter((file) => file.type === "file" && file.name.toLowerCase().endsWith(".txt"))
            .sort((a, b) => b.name.localeCompare(a.name));

        const seen = getSeenUpdates();
        const unreadCount = inboxFiles.filter((f) => !seen.includes(f.name)).length;
        updateInboxBadge(unreadCount);
        renderInboxList(seen);

        const inboxTab = document.getElementById("inbox-tab");
        const counter = document.getElementById("song-count");
        if (inboxTab && inboxTab.classList.contains("active") && counter) {
            counter.innerText = `${inboxFiles.length} updates`;
        }
    } catch (err) {
        console.warn("Error checking Inbox updates:", err);
    }
}

function renderInboxEmpty(message) {
    const list = document.getElementById("inbox-list");
    if (list) list.innerHTML = `<li class="inbox-empty">${message}</li>`;
}

function renderInboxList(seen) {
    const list = document.getElementById("inbox-list");
    if (!list) return;

    if (inboxFiles.length === 0) {
        renderInboxEmpty("No updates yet.");
        return;
    }

    list.innerHTML = "";
    inboxFiles.forEach((file) => {
        const { title, date } = parseUpdateFilename(file.name);
        const li = document.createElement("li");
        if (file.name === activeInboxFilename) li.classList.add("active");
        if (!seen.includes(file.name)) li.classList.add("unread");

        const titleSpan = document.createElement("span");
        titleSpan.className = "inbox-item-title";
        titleSpan.innerText = title;
        li.appendChild(titleSpan);

        if (date) {
            const dateSpan = document.createElement("span");
            dateSpan.className = "inbox-item-date";
            dateSpan.innerText = date;
            li.appendChild(dateSpan);
        }

        li.addEventListener("click", () => {
            activeInboxFilename = file.name;
            document.querySelectorAll("#inbox-list li").forEach((el) => el.classList.remove("active"));
            li.classList.add("active");
            li.classList.remove("unread");
            loadInboxMessage(file);
        });

        list.appendChild(li);
    });
}

async function loadInboxMessage(file) {
    const titleEl = document.getElementById("inbox-msg-title");
    const bodyEl = document.getElementById("inbox-msg-body");
    if (titleEl) titleEl.innerText = formatUpdateTitle(file.name);
    if (bodyEl) bodyEl.innerText = "Loading...";

    try {
        const res = await fetch(file.download_url);
        const text = await res.text();
        if (bodyEl) bodyEl.innerText = text;
        markUpdateSeen(file.name);
    } catch (err) {
        if (bodyEl) bodyEl.innerText = "Error loading update.";
    }
}
