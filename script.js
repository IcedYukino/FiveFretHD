let songs = [];
let currentTab = "all";
let sortDirection = 1;

// Subfolders inside ./data/ that each contain a single text file (e.g., ./data/rb1/songs.txt)
const DATA_SUBFOLDERS = [
    "rb1", "rb1dlc", "rb2", "rb2dlc", "rbn1",
    "acdc", "tbrb", "tbrbdlc", "lrb", "rb3", "rb3dlc",
    "rbn2", "rbb", "rb4", "rb4dlc", "rbr", "fnfestival", "stagetour"
];

const SONGS_TXT_FILENAME = "songs.txt";
const ALBUM_ART_DIR = "./assets/album";
const FALLBACK_COVER_URL = "./assets/album/null.png";

function sanitizeArtworkPart(value) {
    return (value || "")
        .replace(/[\\/*?"<>|]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function resolveCoverUrl(entry, artist = "", album = "", title = "") {
    const rawCover = (entry.cover || entry.artwork || "").trim();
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

window.addEventListener("DOMContentLoaded", async () => {
    await loadSongs("all");
    setupOverlayClose();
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
    if (!month) return date;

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

async function loadSongs(tab) {
    try {
        const loadedSongs = [];

        for (const subfolder of DATA_SUBFOLDERS) {
            const txtUrl = `./data/${encodeURIComponent(subfolder)}/${SONGS_TXT_FILENAME}`;

            try {
                const res = await fetch(txtUrl);
                if (!res.ok) continue;

                const rawText = await res.text();
                const entries = parseSongEntries(rawText);

                for (const entry of entries) {
                    const title = entry.name || entry.title;
                    if (!title) continue;

                    const artist = entry.artist || "Unknown Artist";
                    const album = entry.album || "";

                    const rawRating = entry.rating;
                    let ratingCode = "NR";
                    if (rawRating == "1" || rawRating === 1) ratingCode = "FF";
                    else if (rawRating == "2" || rawRating === 2) ratingCode = "SR";
                    else if (rawRating == "3" || rawRating === 3) ratingCode = "M";

                    loadedSongs.push({
                        title,
                        artist,
                        album,
                        year: entry.year || "",
                        release: entry.date_released || entry.release || "",
                        genre: entry.genre || "",
                        charter: entry.charter || entry.frets || "",
                        rating: ratingCode,
                        category: entry.icon || entry.category || subfolder,
                        master: entry.master !== "false",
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
            } catch (err) {
                console.warn(`Could not load ${SONGS_TXT_FILENAME} for subfolder: ${subfolder}`, err);
            }
        }

        if (tab === "all") {
            songs = loadedSongs;
        } else {
            songs = loadedSongs.filter(
                song => song.category && song.category.toLowerCase() === tab.toLowerCase()
            );
        }

        songs.sort((a, b) => a.title.localeCompare(b.title));
        displaySongs(songs);
        const counter = document.getElementById("song-count");
        if (counter) counter.innerText = `${songs.length} songs`;
    } catch (err) {
        console.warn("Error loading songs from text files", err);
    }
}

function parseIni(text) {
    const result = {};
    text.split(/\r?\n/).forEach(line => {
        line = line.trim();
        if (!line || line.startsWith(";") || line.startsWith("#") || (line.startsWith("[") && line.endsWith("]"))) {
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

    songList.forEach(song => {
        const card = document.createElement("div");
        card.className = `song ${song.category || ""}`;

        const rating = song.rating || "NR";
        const coverTag = song.master === false ? `<div class="cover-tag">COVER</div>` : "";
        const file = song.file || "#";
        const vocalsImg = `./assets/vocals${song.harm && song.harm > 1 ? song.harm : ""}.png`;

        card.innerHTML = `
<div class="cover-container">
<img class="song-cover" src="${song.cover}" loading="lazy">
${coverTag}
</div>

<h3>
<a class="song-download"
href="${file}"
download
onclick="event.stopPropagation()">
${song.title}
</a>
</h3>

<p>${song.artist}</p>

<div class="genre-row">
${song.category ? `<img class="source-icon" src="./assets/${song.category}.png">` : ""}
<span class="genre-tag ${song.genre?.toLowerCase().replace(/[^a-z]/g, "")}">
${song.genre || ""}
</span>
<span class="song-rating ${rating}">
${rating}
</span>
</div>

<div class="difficulty-dropdown">
<div class="instrument">
<img class="instrument-icon" src="./assets/guitar.png">
${createDifficulty(song.difficulty?.guitar)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/proguitar.png">
${createDifficulty(song.difficulty?.proguitar)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/bass.png">
${createDifficulty(song.difficulty?.bass)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/probass.png">
${createDifficulty(song.difficulty?.probass)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/drums.png">
${createDifficulty(song.difficulty?.drums)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/keys.png">
${createDifficulty(song.difficulty?.keys)}
</div>

<div class="instrument">
<img class="instrument-icon" src="./assets/prokeys.png">
${createDifficulty(song.difficulty?.prokeys)}
</div>

<div class="instrument">
<img class="instrument-icon" src="${vocalsImg}">
${createDifficulty(song.difficulty?.vocals)}
</div>

<div class="more-info-row">
<button class="more-info-btn">More Info</button>
</div>
</div>
`;

        const coverImg = card.querySelector(".song-cover");
        applyCoverFallback(coverImg);

        grid.appendChild(card);

        const dropdown = card.querySelector(".difficulty-dropdown");
        card.addEventListener("click", () => {
            dropdown.classList.toggle("open");
        });

        const infoBtn = card.querySelector(".more-info-btn");
        infoBtn.addEventListener("click", e => {
            e.stopPropagation();
            openSongInfo(song);
        });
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

function openSongInfo(song) {
    const overlay = document.getElementById("song-info-overlay");
    if (!overlay) return;
    const rating = song.rating || "NR";

    const infoCover = document.getElementById("info-cover");
    if (infoCover) {
        delete infoCover.dataset.fallbackApplied;
        applyCoverFallback(infoCover);
        infoCover.src = song.cover;
    }

    const bg = document.querySelector(".overlay-bg");
    if (bg) bg.style.backgroundImage = `url(${song.cover}), url(${FALLBACK_COVER_URL})`;

    document.getElementById("info-title").innerText = song.title || "";
    document.getElementById("info-artist").innerText = song.artist || "";
    document.getElementById("info-album").innerText = song.album || "";
    document.getElementById("info-year").innerText = song.year || "";
    document.getElementById("info-release").innerText = formatReleaseDate(song.release);

    document.getElementById("info-genre").innerHTML = `
<span class="genre-tag ${song.genre?.toLowerCase().replace(/[^a-z]/g, "")}">
${song.genre || ""}
</span>`;

    const sourceNames = {
        "rb1": "Rock Band",
        "rb1dlc": "Rock Band DLC",
        "rb2": "Rock Band 2",
        "rb2dlc": "Rock Band 2 DLC",
        "acdc": "AC/DC LIVE: Rock Band",
        "rbn1": "Rock Band Network 1.0",
        "tbrb": "The Beatles: Rock Band",
        "tbrbdlc": "The Beatles: Rock Band DLC",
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

    const sourceName = sourceNames[song.category] || song.category || "";

    document.getElementById("info-source").innerHTML = `
<span class="source-row">
  ${song.category ? `<img class="source-icon" src="./assets/${song.category}.png">` : ""}
  <span>${sourceName}</span>
</span>`;

    const ratingNames = {
        "NR": "Not Rated",
        "FF": "Family Friendly",
        "SR": "Supervision Recommended",
        "M": "Mature"
    };

    const ratingText = ratingNames[rating] || rating;

    document.getElementById("info-rating").innerHTML = `
<span class="song-rating ${rating}">
${ratingText}
</span>`;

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
        const isValidUrl = /^(https?:\/\/|\/|\.\/|\.\.\/)/i.test(href);
        const hasLink = isValidUrl && !/^link\s*here$/i.test(href);
        downloadLink.href = hasLink ? href : "#";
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
    const input = document.getElementById("search").value.toLowerCase();
    const filtered = songs.filter(song =>
        song.title.toLowerCase().includes(input) ||
        song.artist.toLowerCase().includes(input)
    );
    displaySongs(filtered);
    const counter = document.getElementById("song-count");
    if (counter) counter.innerText = `${filtered.length} songs`;
}

function sortSongs(type) {
    songs.sort((a, b) => {
        const A = (a[type] || "").toLowerCase();
        const B = (b[type] || "").toLowerCase();
        if (A < B) return -1 * sortDirection;
        if (A > B) return 1 * sortDirection;
        return 0;
    });
    displaySongs(songs);
    sortDirection *= -1;
}

async function switchTab(tab, button) {
    currentTab = tab;
    document.querySelectorAll(".tab").forEach(btn => {
        btn.classList.remove("active");
    });
    if (button) button.classList.add("active");
    await loadSongs(tab);
}

window.addEventListener("DOMContentLoaded", () => {
    const randomBtn = document.getElementById("randomSong");
    if (!randomBtn) return;

    randomBtn.addEventListener("click", () => {
        if (songs.length === 0) return;
        const random = songs[Math.floor(Math.random() * songs.length)];
        displaySongs(songs);

        setTimeout(() => {
            const cards = document.querySelectorAll(".song");
            cards.forEach(card => {
                if (card.querySelector("h3").innerText === random.title) {
                    card.scrollIntoView({
                        behavior: "smooth",
                        block: "center"
                    });
                    card.style.boxShadow = "0 0 25px #0aa3ff";
                    const dropdown = card.querySelector(".difficulty-dropdown");
                    if (dropdown) dropdown.classList.add("open");
                }
            });
        }, 100);
    });
});
