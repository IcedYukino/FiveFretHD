let songs = [];
let currentTab = "all";
let currentSortKey = "title";
let sortDirection = 1;
let activeLoadToken = 0;

// Subfolders inside ./data/ that each contain a single text file (e.g., ./data/rb1/songs.txt)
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
    "lrb": "Lego Rock Band",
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

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&")
        .replace(/</g, "<")
        .replace(/>/g, ">")
        .replace(/"/g, """)
        .replace(/'/g, "'");
}

function sanitizeClassToken(value) {
    return String(value ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, "");
}

function sanitizeArtworkPart(value) {
    return String(value ?? "")
        .replace(/[\\/*?"<>|]/g, "")
        .replace(/\s+/g, "")
        .trim();
}

function resolveCoverUrl(entry, artist = "", album = "", title = "") {
    const rawCover = String(entry.cover || entry.artwork || "").trim();
    if (rawCover) {
        return rawCover;
    }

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
    imgEl.onerror = () => {
        if (imgEl.dataset.fallbackApplied) return;
        imgEl.dataset.fallbackApplied = "true";
        imgEl.src = FALLBACK_COVER_URL;
    };
    if (imgEl.dataset.fallbackApplied && imgEl.src !== FALLBACK_COVER_URL) {
        delete imgEl.dataset.fallbackApplied;
    }
}

function setElementText(id, text) {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
}

function setElementHtml(id, html) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
}

window.addEventListener("DOMContentLoaded", async () => {
    setupOverlayClose();
    setupRandomSongButton();
    await loadSongs(currentTab);
});

function formatReleaseDate(date) {
    if (!date) return "";
    const separator = date.includes("/") ? "/" : "-";
    const parts = date.split(separator);
    if (parts.length !== 3) return date;

    const year = parts[0];
    const monthIdx = parseInt(parts[1], 10) - 1;
    const dayNum = parseInt(parts[2], 10);

    const months = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"
    ];
    const month = months[monthIdx];
    if (!month || Number.isNaN(dayNum)) return date;

    let suffix = "th";
    if (dayNum % 10 === 1 && dayNum !== 11) suffix = "st";
    else if (dayNum % 10 === 2 && dayNum !== 12) suffix = "nd";
    else if (dayNum % 10 === 3 && dayNum !== 13) suffix = "rd";

    return `${month} ${dayNum}${suffix}, ${year}`;
}

function parseSongEntries(text) {
    const blocks = text.split(/^\s*(?:---|===)\s*$/m);
    const entries = [];

    for (const block of blocks) {
        const parsed = parseIni(block);
        if (Object.keys(parsed).length > 0) {
            entries.push(parsed);
        }
    }

    return entries;
}

function parseOptionalInt(val) {
    if (val === undefined || val === null || val === "") return undefined;
    const n = parseInt(val, 10);
    return Number.isNaN(n) ? undefined : n;
}

function parseMasterFlag(val) {
    if (val === undefined || val === null || val === "") return true;
    return !/^(false|0|no|off)$/i.test(String(val).trim());
}

async function fetchSubfolderSongs(subfolder) {
    const txtUrl = `./data/${encodeURIComponent(subfolder)}/${SONGS_TXT_FILENAME}`;

    try {
        const res = await fetch(txtUrl);
        if (!res.ok) return [];

        const rawText = await res.text();
        const entries = parseSongEntries(rawText);
        const subfolderSongs = [];

        for (const entry of entries) {
            const title = entry.name || entry.title;
            if (!title) continue;

            const artist = entry.artist || "Unknown Artist";
            const album = entry.album || "";

            const rawRating = String(entry.rating ?? "").trim();
            let ratingCode = "NR";
            if (rawRating === "1") ratingCode = "FF";
            else if (rawRating === "2") ratingCode = "SR";
            else if (rawRating === "3") ratingCode = "M";

            subfolderSongs.push({
                title,
                artist,
                album,
                year: entry.year || "",
                release: entry.date_released || entry.release || "",
                genre: entry.genre || "",
                charter: entry.charter || entry.frets || "",
                rating: ratingCode,
                category: entry.icon || entry.category || subfolder,
                master: parseMasterFlag(entry.master),
                file: entry.download || entry.file || "#",
                harm: parseInt(entry.harm, 10) || 1,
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

        return subfolderSongs;
    } catch (err) {
        console.warn(`Could not load ${SONGS_TXT_FILENAME} for subfolder: ${subfolder}`, err);
        return [];
    }
}

function compareSongs(a, b, key = currentSortKey, direction = sortDirection) {
    const A = String(a[key] ?? "").toLowerCase();
    const B = String(b[key] ?? "").toLowerCase();
    const cmp = A.localeCompare(B);
    return cmp * direction;
}

function getFilteredSongs() {
    const searchEl = document.getElementById("search");
    const query = (searchEl?.value || "").trim().toLowerCase();

    let list = songs;
    if (query) {
        list = list.filter(song =>
            song.title.toLowerCase().includes(query) ||
            song.artist.toLowerCase().includes(query)
        );
    }

    return [...list].sort((a, b) => compareSongs(a, b));
}

async function loadSongs(tab) {
    const token = ++activeLoadToken;

    try {
        const batches = await Promise.all(
            DATA_SUBFOLDERS.map(subfolder => fetchSubfolderSongs(subfolder))
        );
        if (token !== activeLoadToken) return;

        const loadedSongs = batches.flat();

        if (tab === "all") {
            songs = loadedSongs;
        } else {
            const targetTab = tab.toLowerCase();
            songs = loadedSongs.filter(
                song => song.category && song.category.toLowerCase() === targetTab
            );
        }

        currentSortKey = "title";
        sortDirection = 1;

        const visibleSongs = getFilteredSongs();
        displaySongs(visibleSongs);
        updateSongCount(visibleSongs.length);
    } catch (err) {
        console.warn("Error loading songs from text files", err);
    }
}

function updateSongCount(count) {
    const counter = document.getElementById("song-count");
    if (counter) counter.innerText = `${count} songs`;
}

function parseIni(text) {
    const result = {};
    text.split(/\r?\n/).forEach(line => {
        line = line.trim();
        if (
            !line ||
            line.startsWith(";") ||
            line.startsWith("#") ||
            (line.startsWith("[") && line.endsWith("]"))
        ) {
            return;
        }
        const eqIndex = line.indexOf("=");
        if (eqIndex !== -1) {
            const key = line.substring(0, eqIndex).trim().toLowerCase();
            const value = line.substring(eqIndex + 1).trim();
            if (value !== "") {
                result[key] = value;
            }
        }
    });
    return result;
}

function displaySongs(songList) {
    const grid = document.getElementById("song-grid");
    if (!grid) return;
    grid.innerHTML = "";

    songList.forEach((song, index) => {
        const card = document.createElement("div");
        const safeCategory = sanitizeClassToken(song.category);
        const safeGenreClass = sanitizeClassToken(song.genre);
        const rating = sanitizeClassToken(song.rating) || "NR";
        const coverTag = song.master === false ? `<div class="cover-tag">COVER</div>` : "";
        const file = isValidDownloadUrl(song.file) ? song.file.trim() : "#";
        const vocalsImg = `./assets/vocals${song.harm && song.harm > 1 ? song.harm : ""}.png`;

        card.className = `song ${safeCategory}`.trim();
        card.dataset.songIndex = String(index);

        card.innerHTML = `
<div class="cover-container">
<img class="song-cover" src="${escapeHtml(song.cover)}" alt="${escapeHtml(song.title)} cover" loading="lazy">
${coverTag}
</div>

<h3>
<a class="song-download"
href="${escapeHtml(file)}"
download
onclick="event.stopPropagation()">
${escapeHtml(song.title)}
</a>
</h3>

<p>${escapeHtml(song.artist)}</p>

<div class="genre-row">
${song.category ? `<img class="source-icon" src="./assets/${encodeURIComponent(song.category)}.png" alt="">` : ""}
<span class="genre-tag ${safeGenreClass}">
${escapeHtml(song.genre || "")}
</span>
<span class="song-rating ${escapeHtml(rating)}">
${escapeHtml(rating)}
</span>
</div>

<div class="difficulty-dropdown">
<div class="instrument">
<img class="instrument-icon" src="./assets/guitar.png" alt="Guitar">
${createDifficulty(song.difficulty?.guitar)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/proguitar.png" alt="Pro Guitar">
${createDifficulty(song.difficulty?.proguitar)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/bass.png" alt="Bass">
${createDifficulty(song.difficulty?.bass)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/probass.png" alt="Pro Bass">
${createDifficulty(song.difficulty?.probass)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/drums.png" alt="Drums">
${createDifficulty(song.difficulty?.drums)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/keys.png" alt="Keys">
${createDifficulty(song.difficulty?.keys)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/prokeys.png" alt="Pro Keys">
${createDifficulty(song.difficulty?.prokeys)}
</div>

<div class="instrument">
<img class="instrument-icon" src="${escapeHtml(vocalsImg)}" alt="Vocals">
${createDifficulty(song.difficulty?.vocals)}
</div>

<div class="more-info-row">
<button type="button" class="more-info-btn">More Info</button>
</div>
</div>
`;

        const coverImg = card.querySelector(".song-cover");
        applyCoverFallback(coverImg);

        grid.appendChild(card);

        const dropdown = card.querySelector(".difficulty-dropdown");
        card.addEventListener("click", () => {
            if (dropdown) dropdown.classList.toggle("open");
        });

        const infoBtn = card.querySelector(".more-info-btn");
        if (infoBtn) {
            infoBtn.addEventListener("click", e => {
                e.stopPropagation();
                openSongInfo(song);
            });
        }
    });
}

function createDifficulty(level) {
    if (level === undefined || level === null || level === -1) {
        return `<div class="no-part">NO PART</div>`;
    }

    let bars = "";
    for (let i = 1; i <= 5; i++) {
        if (level === 6) {
            bars += `<div class="diff red"></div>`;
        } else if (i <= level) {
            bars += `<div class="diff filled"></div>`;
        } else {
            bars += `<div class="diff"></div>`;
        }
    }
    return `<div class="diff-row">${bars}</div>`;
}

function isValidDownloadUrl(href) {
    const trimmed = String(href || "").trim();
    if (!trimmed || trimmed === "#") return false;
    if (/^link\s*here$/i.test(trimmed)) return false;
    return /^(https?:\/\/|\/|\.\/|\.\.\/)/i.test(trimmed);
}

function openSongInfo(song) {
    const overlay = document.getElementById("song-info-overlay");
    if (!overlay) return;

    const rating = song.rating || "NR";
    const safeGenreClass = sanitizeClassToken(song.genre);

    const infoCover = document.getElementById("info-cover");
    if (infoCover) {
        delete infoCover.dataset.fallbackApplied;
        applyCoverFallback(infoCover);
        infoCover.src = song.cover;
    }

    setElementText("info-title", song.title || "");
    setElementText("info-artist", song.artist || "");
    setElementText("info-album", song.album || "");
    setElementText("info-year", song.year || "");
    setElementText("info-release", formatReleaseDate(song.release));

    setElementHtml(
        "info-genre",
        `<span class="genre-tag ${safeGenreClass}">${escapeHtml(song.genre || "")}</span>`
    );

    const sourceName = SOURCE_NAMES[song.category] || song.category || "";
    setElementHtml(
        "info-source",
        `<span class="source-row">
  ${song.category ? `<img class="source-icon" src="./assets/${encodeURIComponent(song.category)}.png" alt="">` : ""}
  <span>${escapeHtml(sourceName)}</span>
</span>`
    );

    const ratingText = RATING_NAMES[rating] || rating;
    setElementHtml(
        "info-rating",
        `<span class="song-rating ${escapeHtml(rating)}">${escapeHtml(ratingText)}</span>`
    );

    const charterEl = document.getElementById("info-charter");
    if (charterEl) {
        if (song.charter) {
            charterEl.textContent = song.charter;
            charterEl.style.color = "";
        } else {
            charterEl.textContent = "Harmonix";
            charterEl.style.color = "#0aa3ff";
        }
    }

    setElementHtml("info-guitar", createDifficulty(song.difficulty?.guitar));
    setElementHtml("info-bass", createDifficulty(song.difficulty?.bass));
    setElementHtml("info-drums", createDifficulty(song.difficulty?.drums));
    setElementHtml("info-proguitar", createDifficulty(song.difficulty?.proguitar));
    setElementHtml("info-probass", createDifficulty(song.difficulty?.probass));
    setElementHtml("info-keys", createDifficulty(song.difficulty?.keys));
    setElementHtml("info-prokeys", createDifficulty(song.difficulty?.prokeys));

    const vocalsImg = `./assets/vocals${song.harm && song.harm > 1 ? song.harm : ""}.png`;
    const vocalsIcon = document.getElementById("info-vocals-icon");
    if (vocalsIcon) vocalsIcon.src = vocalsImg;

    setElementHtml("info-vocals-bars", createDifficulty(song.difficulty?.vocals));
    setElementHtml("info-band-bars", createDifficulty(song.difficulty?.band));

    const downloadLink = document.getElementById("info-download");
    if (downloadLink) {
        const hasLink = isValidDownloadUrl(song.file);
        downloadLink.href = hasLink ? song.file.trim() : "#";
        downloadLink.classList.toggle("is-disabled", !hasLink);
        downloadLink.setAttribute("aria-disabled", String(!hasLink));
        if (hasLink) {
            downloadLink.setAttribute("download", "");
        } else {
            downloadLink.removeAttribute("download");
        }
    }

    overlay.classList.add("open");
}

function closeSongInfo() {
    const overlay = document.getElementById("song-info-overlay");
    if (overlay) overlay.classList.remove("open");
}

function setupOverlayClose() {
    const overlay = document.getElementById("song-info-overlay");
    if (!overlay) return;

    overlay.addEventListener("click", e => {
        if (e.target === overlay) {
            closeSongInfo();
        }
    });

    document.addEventListener("keydown", e => {
        if (e.key === "Escape") {
            closeSongInfo();
        }
    });
}

function searchSongs() {
    const filtered = getFilteredSongs();
    displaySongs(filtered);
    updateSongCount(filtered.length);
}

function sortSongs(type) {
    if (currentSortKey === type) {
        sortDirection *= -1;
    } else {
        currentSortKey = type;
        sortDirection = 1;
    }

    const sorted = getFilteredSongs();
    displaySongs(sorted);
    updateSongCount(sorted.length);
}

async function switchTab(tab, button) {
    currentTab = tab;
    document.querySelectorAll(".tab").forEach(btn => {
        btn.classList.remove("active");
    });
    if (button) button.classList.add("active");
    await loadSongs(tab);
}

function clearRandomHighlights() {
    document.querySelectorAll(".song.is-random-highlight").forEach(card => {
        card.classList.remove("is-random-highlight");
        card.style.boxShadow = "";
    });
}

function setupRandomSongButton() {
    const randomBtn = document.getElementById("randomSong");
    if (!randomBtn) return;

    randomBtn.addEventListener("click", () => {
        const pool = getFilteredSongs();
        if (pool.length === 0) return;

        displaySongs(pool);
        updateSongCount(pool.length);
        clearRandomHighlights();

        const randomIndex = Math.floor(Math.random() * pool.length);
        const targetCard = document.querySelector(`.song[data-song-index="${randomIndex}"]`);
        if (!targetCard) return;

        requestAnimationFrame(() => {
            targetCard.scrollIntoView({
                behavior: "smooth",
                block: "center"
            });
            targetCard.classList.add("is-random-highlight");
            targetCard.style.boxShadow = "0 0 25px #0aa3ff";
            const dropdown = targetCard.querySelector(".difficulty-dropdown");
            if (dropdown) dropdown.classList.add("open");
        });
    });
}
