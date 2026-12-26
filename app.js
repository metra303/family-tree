const GITHUB_OWNER = "metra303";
const GITHUB_REPO = "family-tree";
const DATA_PATH = "data.json";
const TOKEN_BASE64 = "NEJObWdGcjVKSDZPNVNDQTlOTllramdKUFB2NUV2ZnVzZEtvdkgwQ0p1QlpDWldLTzlhS0pDNFRwOW5fbVBGRXpPUmYwWTVJMFFWT0hESkIxMV90YXBfYnVodGln";
let GITHUB_TOKEN = "";
try { GITHUB_TOKEN = atob(TOKEN_BASE64.trim()).split("").reverse().join(""); } catch (e) {}
const ADMIN_PASSWORD = "123";
const TECH_WORKS = false; // Поставь true, чтобы включить плашку тех. работ, или false — чтобы выключить
document.body.classList.toggle("tech-mode", TECH_WORKS);

const SVG_NS = "http://www." + "w3.org" + "/2000/svg";
const GH_API = "https://api." + "github.com" + "/repos/" + GITHUB_OWNER + "/" + GITHUB_REPO + "/contents/" + DATA_PATH;
const DEFAULT_AVATAR = "data:image/svg+xml;utf8,<svg xmlns='" + SVG_NS + "' viewBox='0 0 100 100'><rect width='100' height='100' fill='%23cbd5e1'/><circle cx='50' cy='38' r='18' fill='%23ffffff'/><path d='M20 88 C20 65, 80 65, 80 88' fill='%23ffffff'/></svg>";
const GH_API_URL = GH_API;

let people = new Array();
let allTrees = new Array();
let activeTreeIds = new Array();
let currentFileSha = null;
let localFileHandle = null;
let fileSha = null;
let selectedId = null;
let isEditMode = false;
let tempPhotoData = "";

let scale = 1, panX = 100, panY = 60;
let isPanning = false, startPanX = 0, startPanY = 0;
let draggedCard = null, dragOffsetX = 0, dragOffsetY = 0;

let touchMode = null;
let initialPinchDist = 0;
let initialScale = 1;
let pinchCenter = { x: 0, y: 0 };

const viewport = document.getElementById('viewport');
const canvas = document.getElementById('canvas');
const cardsContainer = document.getElementById('cards');
const linesSvg = document.getElementById('lines');
const guidesSvg = document.getElementById('guides');
const sidebar = document.getElementById('sidebar');
const statusEl = document.getElementById('syncStatus');

const defaultData = new Array(
    { id: 1, name: "Иванов Иван Петрович", gender: "male", birthDate: "1950-05-12", deathDate: "2020-11-03", bio: "Основатель ветки.", fid: null, mid: null, partner: 2, photo: "", x: 180, y: 80 },
    { id: 2, name: "Иванова Мария Сергеевна", gender: "female", birthDate: "1953-08-24", deathDate: "", bio: "Учительница.", fid: null, mid: null, partner: 1, photo: "", x: 480, y: 80 },
    { id: 3, name: "Иванов Алексей Иванович", gender: "male", birthDate: "1980-02-15", deathDate: "", bio: "Старший сын.", fid: 1, mid: 2, partner: null, photo: "", x: 330, y: 270 }
);

function isMobileDevice() {
    return window.innerWidth <= 768;
}

function formatDateRu(str) {
    if (!str) return "";
    const s = str.trim();
    const isoFull = s.split("-");
    if (isoFull.length === 3) return isoFull.at(2) + "." + isoFull.at(1) + "." + isoFull.at(0);
    if (isoFull.length === 2) return isoFull.at(1) + "." + isoFull.at(0);
    return s;
}

function getDisplayDates(p) {
    if (p.birthDate || p.deathDate || p.isAlive) {
        const b = formatDateRu(p.birthDate) || "?";
        if (p.isAlive) return b + " — н.в.";
        const d = p.deathDate ? formatDateRu(p.deathDate) : "?";
        return b + " — " + d;
    }
    return p.dates || "";
}

function toggleDeathInput() {
    const alive = document.getElementById('inpIsAlive').checked;
    const deathInp = document.getElementById('inpDeath');
    deathInp.disabled = alive;
    if (alive) deathInp.value = "";
}

function normalizePeopleData(list) {
    list.forEach((p, idx) => {
        if (typeof p.x !== 'number') p.x = 180 + (idx % 3) * 280;
        if (typeof p.y !== 'number') p.y = 80 + Math.floor(idx / 3) * 190;
        if (!p.partner && Array.isArray(p.pids) && p.pids.length > 0) p.partner = p.pids.at(0);
    });
    list.forEach(p => {
        if (p.partner) {
            const spouse = list.find(s => s.id === p.partner);
            if (spouse && !spouse.partner) spouse.partner = p.id;
        }
    });
    return list;
}

function syncSingleTreeFromPeople() {
    if (activeTreeIds.length !== 1) return;
    const curTree = allTrees.find(t => t.id === activeTreeIds.at(0));
    if (!curTree) return;
    const validIds = new Set(people.filter(p => p.id >= 0).map(p => p.id));
    curTree.people = people
        .filter(p => p.id >= 0)
        .map(p => ({
            ...p,
            fid: (p.fid && validIds.has(p.fid)) ? p.fid : null,
            mid: (p.mid && validIds.has(p.mid)) ? p.mid : null,
            partner: (p.partner && validIds.has(p.partner)) ? p.partner : null
        }));
}

function toBase64Utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    bytes.forEach(b => bin += String.fromCharCode(b));
    return btoa(bin);
}

function handleEditToggle() {
    if (isMobileDevice()) return;
    if (isEditMode) {
        isEditMode = false;
        updateModeUI();
    } else {
        document.getElementById('passwordInput').value = "";
        document.getElementById('passwordError').classList.add('hidden');
        document.getElementById('modalOverlay').classList.remove('hidden');
        document.getElementById('passwordInput').focus();
    }
}

function closeModal() { document.getElementById('modalOverlay').classList.add('hidden'); }
function checkPassword() {
    if (document.getElementById('passwordInput').value === ADMIN_PASSWORD) {
        isEditMode = true;
        closeModal();
        updateModeUI();
    } else {
        document.getElementById('passwordError').classList.remove('hidden');
    }
}

function updateModeUI() {
    const badge = document.getElementById('modeBadge');
    const btnAdd = document.getElementById('btnAddPerson');
    const btnAuto = document.getElementById('btnAutoLayout');
    const btnToggle = document.getElementById('btnToggleEdit');
    const btnExport = document.getElementById('btnExportOffline');
    if (isEditMode) {
        badge.textContent = "Режим редактирования";
        badge.classList.add('admin');
        btnAdd.classList.remove('hidden');
        btnAuto.classList.remove('hidden');
        if (btnExport) btnExport.classList.add('hidden');
        btnToggle.textContent = "🔓 Завершить правки";
    } else {
        badge.textContent = "Режим просмотра";
        badge.classList.remove('admin');
        btnAdd.classList.add('hidden');
        btnAuto.classList.add('hidden');
        if (btnExport) btnExport.classList.remove('hidden');
        btnToggle.textContent = "🔒 Редактировать";
    }
    if (selectedId) openSidebar(selectedId);
}

async function loadData() {
    statusEl.textContent = "Загрузка...";
    try {
        let parsed = null;
        try {
            const res = await fetch("data.json?t=" + Date.now());
            if (res.ok) parsed = await res.json();
        } catch (e) {}

        if (!parsed) {
            const apiRes = await fetch(GH_API + "?t=" + Date.now(), {
                headers: {
                    "Authorization": "Bearer " + GITHUB_TOKEN,
                    "Accept": "application/vnd.github+json"
                }
            });
            if (!apiRes.ok) throw new Error("API " + apiRes.status);
            const apiJson = await apiRes.json();
            currentFileSha = apiJson.sha || null;
            const bin = atob((apiJson.content || "").replace(/\s/g, ""));
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            parsed = JSON.parse(new TextDecoder().decode(bytes));
        }

        if (parsed && Array.isArray(parsed.trees) && parsed.trees.length > 0) {
            allTrees = parsed.trees;
            allTrees.forEach(t => { t.people = normalizePeopleData(t.people || new Array()); });
        } else if (Array.isArray(parsed) && parsed.length > 0) {
            allTrees = new Array({ id: "tree_main", name: "Основная родословная", people: normalizePeopleData(parsed) });
        } else {
            allTrees = new Array({ id: "tree_main", name: "Основная родословная", people: normalizePeopleData(defaultData) });
        }

        let savedIds = new Array();
        try {
            const rawSaved = localStorage.getItem("familyTreeActiveIds");
            if (rawSaved) savedIds = JSON.parse(rawSaved);
        } catch (err) {}

        const validSaved = Array.isArray(savedIds) ? savedIds.filter(id => allTrees.some(t => t.id === id)) : new Array();
        activeTreeIds = validSaved.length > 0 ? validSaved : new Array(allTrees.at(0).id);
        applyActiveTrees();
        statusEl.textContent = "Синхронизировано";
    } catch (e) {
        console.error("Ошибка в loadData:", e);
        statusEl.textContent = "Ошибка: " + (e.message || "сети");
        allTrees = new Array({ id: "tree_main", name: "Основная родословная", people: normalizePeopleData(defaultData) });
        activeTreeIds = new Array("tree_main");
        applyActiveTrees();
    }
}

async function saveData() {
    syncSingleTreeFromPeople();
    const isLocal = location.hostname === "localhost" || location.hostname === "127.0.0.1" || location.protocol === "file:";

    if (isLocal && window.showSaveFilePicker) {
        statusEl.textContent = "Локальное сохранение...";
        try {
            if (!localFileHandle) {
                localFileHandle = await window.showSaveFilePicker({
                    suggestedName: "data.json",
                    types: [{ description: "JSON файл", accept: { "application/json": [".json"] } }]
                });
            }
            const writable = await localFileHandle.createWritable();
            await writable.write(JSON.stringify({ trees: allTrees }, null, 2));
            await writable.close();
            statusEl.textContent = "Сохранено локально";
        } catch (e) {
            console.error(e);
            statusEl.textContent = "Отмена или ошибка записи";
        }
        return;
    }

    statusEl.textContent = "Сохранение...";
    try {
        let latestSha = currentFileSha || null;
        const checkRes = await fetch(GH_API_URL + "?t=" + Date.now(), {
            headers: {
                "Authorization": "Bearer " + GITHUB_TOKEN,
                "Accept": "application/vnd.github+json"
            }
        });
        if (checkRes.ok) {
            const checkJson = await checkRes.json();
            if (checkJson.sha) latestSha = checkJson.sha;
        }

        const payload = {
            message: "Обновление родословной",
            content: toBase64Utf8(JSON.stringify({ trees: allTrees }, null, 2))
        };
        if (latestSha) payload.sha = latestSha;

        const res = await fetch(GH_API_URL, {
            method: "PUT",
            headers: {
                "Authorization": "Bearer " + GITHUB_TOKEN,
                "Accept": "application/vnd.github+json",
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            const resJson = await res.json();
            if (resJson.content && resJson.content.sha) {
                currentFileSha = resJson.content.sha;
            }
            statusEl.textContent = "Сохранено на GitHub";
        } else if (res.status === 401 || res.status === 403) {
            statusEl.textContent = "Ошибка прав токена";
        } else {
            statusEl.textContent = "Ошибка сохранения (" + res.status + ")";
        }
    } catch (e) {
        console.error(e);
        statusEl.textContent = "Ошибка сети при сохранении";
    }
}

function handleSearch() {
    const query = document.getElementById('searchInput').value.trim().toLowerCase();
    const box = document.getElementById('searchResults');
    if (!query) {
        box.classList.add('hidden');
        return;
    }

    const matches = people.filter(p => (p.name || '').toLowerCase().includes(query));
    box.innerHTML = '';

    if (matches.length === 0) {
        box.innerHTML = '<div class="search-empty">Никого не найдено</div>';
    } else {
        matches.forEach(p => {
            const item = document.createElement('div');
            item.className = 'search-item';
            item.innerHTML = '<img src="' + (p.photo || DEFAULT_AVATAR) + '" alt=""><div><div class="search-item-name">' + (p.name || 'Без имени') + '</div><div class="search-item-dates">' + getDisplayDates(p) + '</div></div>';
            item.onclick = () => {
                focusOnPerson(p.id);
                box.classList.add('hidden');
                document.getElementById('searchInput').value = p.name;
            };
            box.appendChild(item);
        });
    }
    box.classList.remove('hidden');
}

function handleSearchKey(e) {
    if (e.key === 'Enter') {
        const query = document.getElementById('searchInput').value.trim().toLowerCase();
        const matches = people.filter(p => (p.name || '').toLowerCase().includes(query));
        if (matches.length > 0) {
            focusOnPerson(matches.at(0).id);
            document.getElementById('searchResults').classList.add('hidden');
        }
    } else if (e.key === 'Escape') {
        document.getElementById('searchResults').classList.add('hidden');
    }
}
document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) {
        document.getElementById('searchResults').classList.add('hidden');
    }
});

function focusOnPerson(id) {
    const p = people.find(item => item.id === id);
    if (!p) return;

    const cardEl = cardsContainer.querySelector('.card[data-id="' + p.id + '"]');
    const cardW = 220;
    const cardH = cardEl ? cardEl.offsetHeight : 78;

    const mobile = isMobileDevice();
    const visibleW = mobile ? viewport.clientWidth : (viewport.clientWidth - 350);
    const visibleH = mobile ? (viewport.clientHeight * 0.35) : viewport.clientHeight;

    scale = mobile ? 0.9 : 1;
    panX = Math.round(visibleW / 2 - (p.x + cardW / 2) * scale);
    panY = Math.round(visibleH / 2 - (p.y + cardH / 2) * scale);

    canvas.classList.add('smooth-pan');
    updateTransform();
    setTimeout(() => canvas.classList.remove('smooth-pan'), 480);

    openSidebar(p.id);
}

function applySnapAlignment(card) {
    guidesSvg.innerHTML = '';
    const SNAP_DIST = 10;
    const cardW = 220;
    let snappedX = false;
    let snappedY = false;

    people.forEach(other => {
        if (other.id === card.id) return;

        if (!snappedY && Math.abs(card.y - other.y) <= SNAP_DIST) {
            card.y = other.y;
            snappedY = true;
            const minX = Math.min(card.x, other.x) - 40;
            const maxX = Math.max(card.x, other.x) + cardW + 40;
            drawGuideLine(minX, card.y, maxX, card.y);
        }

        if (!snappedX && Math.abs(card.x - other.x) <= SNAP_DIST) {
            card.x = other.x;
            snappedX = true;
            const minY = Math.min(card.y, other.y) - 40;
            const maxY = Math.max(card.y, other.y) + 120;
            drawGuideLine(card.x + cardW / 2, minY, card.x + cardW / 2, maxY);
        }
    });
}

function drawGuideLine(x1, y1, x2, y2) {
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', x1);
    line.setAttribute('y1', y1);
    line.setAttribute('x2', x2);
    line.setAttribute('y2', y2);
    line.setAttribute('stroke', '#3b82f6');
    line.setAttribute('stroke-width', '1.5');
    line.setAttribute('stroke-dasharray', '4,4');
    guidesSvg.appendChild(line);
}
function autoLayout(skipSave) {
    if (!people.length) return;
    people.forEach(p => { p.x = Number(p.x) || 0; p.y = Number(p.y) || 0; });

    function getDegree(p) {
        let deg = 0;
        if (p.fid) deg++;
        if (p.mid) deg++;
        if (p.partner) deg++;
        deg += people.filter(c => c.fid === p.id || c.mid === p.id).length;
        return deg;
    }

    const levels = new Map();
    const sortedByDegree = [...people].sort((a, b) => getDegree(b) - getDegree(a));

    sortedByDegree.forEach(startNode => {
        if (levels.has(startNode.id)) return;
        levels.set(startNode.id, 0);
        const queue = [startNode];

        while (queue.length > 0) {
            const curr = queue.shift();
            const curLvl = levels.get(curr.id);

            const neighbors = [
                { id: curr.fid, delta: -1 },
                { id: curr.mid, delta: -1 },
                { id: curr.partner, delta: 0 }
            ];

            people.forEach(c => {
                if (c.fid === curr.id || c.mid === curr.id) {
                    neighbors.push({ id: c.id, delta: 1 });
                }
            });

            neighbors.forEach(n => {
                if (!n.id) return;
                const target = people.find(x => x.id === n.id);
                if (target && !levels.has(target.id)) {
                    levels.set(target.id, curLvl + n.delta);
                    queue.push(target);
                }
            });
        }
    });

    const minLvl = Math.min(...Array.from(levels.values()));
    people.forEach(p => levels.set(p.id, (levels.get(p.id) || 0) - minLvl));

    const rows = new Map();
    people.forEach(p => {
        const l = levels.get(p.id) || 0;
        if (!rows.has(l)) rows.set(l, new Array());
        rows.get(l).push(p);
    });

    const isLarge = document.body.classList.contains("large-cards");
    const centerX = 1200, startY = 100, cardW = 220, gapX = 50, spouseGap = 35, gapY = isLarge ? 330 : 200;
    const sortedLevels = Array.from(rows.keys()).sort((a, b) => a - b);

    sortedLevels.forEach(lvl => {
        const row = rows.get(lvl);
        const placed = new Set();
        const blocks = new Array();

        row.forEach(p => {
            if (placed.has(p.id)) return;
            placed.add(p.id);
            const s = p.partner ? row.find(x => x.id === p.partner && !placed.has(x.id)) : null;
            let mem = new Array(p);
            if (s) {
                placed.add(s.id);
                const first = p.gender === 'female' ? s : p;
                const second = first === p ? s : p;
                mem = new Array(first, second);
            }
            let sumX = 0, cnt = 0;
            mem.forEach(m => {
                const f = people.find(x => x.id === m.fid);
                const mo = people.find(x => x.id === m.mid);
                if (f) { sumX += f.x + cardW / 2; cnt++; }
                if (mo) { sumX += mo.x + cardW / 2; cnt++; }
            });
            blocks.push({
                mem: mem,
                width: mem.length === 2 ? (cardW * 2 + spouseGap) : cardW,
                desiredX: cnt > 0 ? (sumX / cnt) : centerX
            });
        });

        blocks.sort((a, b) => a.desiredX - b.desiredX);
        const totalW = blocks.reduce((sum, b) => sum + b.width, 0) + Math.max(0, blocks.length - 1) * gapX;
        let curX = Math.round(centerX - totalW / 2);
        blocks.forEach(b => {
            b.mem.forEach((m, i) => {
                m.x = curX + i * (cardW + spouseGap);
                m.y = startY;
            });
            curX += b.width + gapX;
        });
    });

    const isLargeMode = document.body.classList.contains("large-cards");
    const isPhotosHidden = document.body.classList.contains("hide-photos");
    let currentRowY = startY;
    sortedLevels.forEach(lvl => {
        const row = rows.get(lvl);
        const rowHasPhotos = isLargeMode && !isPhotosHidden && row.some(p => Boolean(p.photo && p.photo.trim()));
        row.forEach(p => { p.y = currentRowY; });
        currentRowY += rowHasPhotos ? 330 : 185;
    });

    function getParentCenterX(p) {
        const f = people.find(x => x.id === p.fid);
        const m = people.find(x => x.id === p.mid);
        if (f && m) return (f.x + m.x + cardW) / 2;
        if (f || m) return (f || m).x + cardW / 2;
        return null;
    }

    for (let iter = 0; iter < 4; iter++) {
        for (let i = 1; i < sortedLevels.length; i++) {
            const row = rows.get(sortedLevels.at(i));
            row.forEach(p => {
                if (!p.partner || p.id > p.partner) return;
                const s = row.find(x => x.id === p.partner);
                if (!s) return;
                const px1 = getParentCenterX(p), px2 = getParentCenterX(s);
                if (px1 !== null && px2 !== null && (p.x - s.x) * (px1 - px2) < 0) {
                    const tmp = p.x; p.x = s.x; s.x = tmp;
                }
            });
        }

        for (let i = 1; i < sortedLevels.length; i++) {
            const row = rows.get(sortedLevels.at(i));
            const placed = new Set(), blocks = new Array();

            row.forEach(p => {
                if (placed.has(p.id)) return;
                placed.add(p.id);
                const s = p.partner ? row.find(x => x.id === p.partner && !placed.has(x.id)) : null;
                let mem = s ? (placed.add(s.id), new Array(p.x <= s.x ? p : s, p.x <= s.x ? s : p)) : new Array(p);

                if (mem.length === 2) {
                    const c0 = getParentCenterX(mem.at(0)), c1 = getParentCenterX(mem.at(1));
                    const curCenter = (mem.at(0).x + mem.at(1).x + cardW) / 2;
                    if (c0 !== null && c1 === null && c0 > curCenter) mem = new Array(mem.at(1), mem.at(0));
                    if (c1 !== null && c0 === null && c1 < curCenter) mem = new Array(mem.at(1), mem.at(0));
                }

                let sumX = 0, cnt = 0;
                mem.forEach(m => {
                    const pc = getParentCenterX(m);
                    if (pc !== null) { sumX += pc; cnt++; }
                });
                const width = mem.length === 2 ? (cardW * 2 + spouseGap) : cardW;
                const fallbackCenter = (mem.at(0).x + mem.at(-1).x + cardW) / 2;
                blocks.push({ mem: mem, width: width, targetCenter: cnt > 0 ? (sumX / cnt) : fallbackCenter });
            });

            blocks.sort((a, b) => a.targetCenter - b.targetCenter);
            let minAllowedX = -Infinity;
            blocks.forEach(b => {
                let leftX = Math.round(b.targetCenter - b.width / 2);
                if (leftX < minAllowedX) leftX = minAllowedX;
                b.mem.forEach((m, idx) => {
                    m.x = leftX + idx * (cardW + spouseGap);
                });
                minAllowedX = leftX + b.width + gapX;
            });
        }

        for (let i = sortedLevels.length - 2; i >= 0; i--) {
            const row = rows.get(sortedLevels.at(i));
            const placed = new Set(), blocks = new Array();

            row.forEach(p => {
                if (placed.has(p.id)) return;
                placed.add(p.id);
                const s = p.partner ? row.find(x => x.id === p.partner && !placed.has(x.id)) : null;
                const mem = s ? (placed.add(s.id), new Array(p.x <= s.x ? p : s, p.x <= s.x ? s : p)) : new Array(p);
                const ids = mem.map(m => m.id);
                const kids = people.filter(c => ids.includes(c.fid) || ids.includes(c.mid));

                const cluster = new Set();
                kids.forEach(k => {
                    cluster.add(k);
                    if (k.partner) {
                        const ks = people.find(x => x.id === k.partner);
                        if (ks && !ks.fid && !ks.mid) cluster.add(ks);
                    }
                });

                let targetCenter = (mem.at(0).x + mem.at(-1).x + cardW) / 2;
                if (cluster.size > 0) {
                    const arr = Array.from(cluster);
                    targetCenter = (Math.min(...arr.map(k => k.x)) + Math.max(...arr.map(k => k.x + cardW))) / 2;
                }
                const width = mem.length === 2 ? (cardW * 2 + spouseGap) : cardW;
                blocks.push({ mem: mem, width: width, targetCenter: targetCenter });
            });

            blocks.sort((a, b) => a.targetCenter - b.targetCenter);
            let minAllowedX = -Infinity;
            blocks.forEach(b => {
                let leftX = Math.round(b.targetCenter - b.width / 2);
                if (leftX < minAllowedX) leftX = minAllowedX;
                b.mem.forEach((m, idx) => {
                    m.x = leftX + idx * (cardW + spouseGap);
                });
                minAllowedX = leftX + b.width + gapX;
            });
        }
    }

    for (let i = sortedLevels.length - 2; i >= 0; i--) {
        const row = rows.get(sortedLevels.at(i));
        row.sort((a, b) => a.x - b.x);
        const placed = new Set();
        let minRightBoundary = -Infinity;

        row.forEach(p => {
            if (placed.has(p.id)) return;
            placed.add(p.id);
            const s = p.partner ? row.find(x => x.id === p.partner && !placed.has(x.id)) : null;
            if (s) placed.add(s.id);
            const mem = s ? (p.x <= s.x ? [p, s] : [s, p]) : [p];
            const ids = mem.map(m => m.id);
            const kids = people.filter(c => ids.includes(c.fid) || ids.includes(c.mid));
            const width = mem.length === 2 ? (cardW * 2 + spouseGap) : cardW;

            if (kids.length === 1) {
                const kid = kids[0];
                let leftX = Math.round(kid.x + cardW / 2 - width / 2);
                if (leftX < minRightBoundary) {
                    const extraShift = minRightBoundary - leftX;
                    leftX = minRightBoundary;
                    const kidRow = rows.get(sortedLevels.at(i + 1));
                    if (kidRow) {
                        kidRow.forEach(kr => {
                            if (kr.x >= kid.x) kr.x += extraShift;
                        });
                    }
                }
                mem.forEach((m, idx) => { m.x = leftX + idx * (cardW + spouseGap); });
                minRightBoundary = leftX + width + gapX;
            } else {
                const curLeft = mem.at(0).x;
                if (curLeft < minRightBoundary) {
                    const shift = minRightBoundary - curLeft;
                    mem.forEach(m => { m.x += shift; });
                }
                minRightBoundary = mem.at(-1).x + cardW + gapX;
            }
        });
    }

    for (let i = 1; i < sortedLevels.length; i++) {
        const row = rows.get(sortedLevels.at(i));
        row.sort((a, b) => a.x - b.x);
        row.forEach(p => {
            if (!p.fid && !p.mid) return;
            const siblings = people.filter(c => (p.fid && c.fid === p.fid) || (p.mid && c.mid === p.mid));
            if (siblings.length === 1) {
                const pc = getParentCenterX(p);
                if (pc !== null) {
                    const targetX = Math.round(pc - cardW / 2);
                    const dx = targetX - p.x;
                    if (dx > 0) {
                        row.forEach(r => { if (r.x >= p.x) r.x += dx; });
                    }
                }
            }
        });
    }

    sortedLevels.forEach(lvl => {
        const row = rows.get(lvl);
        row.sort((a, b) => a.x - b.x);
        for (let i = 1; i < row.length; i++) {
            const prev = row.at(i - 1), curr = row.at(i);
            const minGap = prev.partner === curr.id ? spouseGap : gapX;
            if (curr.x < prev.x + cardW + minGap) {
                curr.x = prev.x + cardW + minGap;
            }
        }
    });

    people.forEach(p => {
        p.x = Math.round(Number(p.x) || 0);
        p.y = Math.round(Number(p.y) || 0);
    });

    render();
    centerView();
    if (!skipSave) saveData();
}

function render() {
    cardsContainer.innerHTML = '';
    people.forEach(p => {
        const hasPhoto = Boolean(p.photo && p.photo.trim());
        const el = document.createElement('div');
        el.className = 'card' + (p.gender === 'female' ? ' female' : '') + (p.id === selectedId ? ' selected' : '') + (!hasPhoto ? ' no-photo' : '');
        el.style.transition = 'none';
        el.style.left = Math.round(p.x) + 'px';
        el.style.top = Math.round(p.y) + 'px';
        el.dataset.id = p.id;
        const treeColors = getPersonTreeColors(p);
        if (treeColors.length === 1) {
            el.classList.add('has-tree-border');
            el.style.setProperty('--tree-border', treeColors[0]);
        } else if (treeColors.length > 1) {
            el.classList.add('has-tree-border');
            const step = 360 / treeColors.length;
            const stops = treeColors.map((col, idx) => col + ' ' + (idx * step) + 'deg ' + ((idx + 1) * step) + 'deg');
            el.style.setProperty('--tree-border', 'conic-gradient(from 0deg, ' + stops.join(', ') + ')');
        }
        const imgHtml = hasPhoto ? '<img class="card-avatar" src="' + p.photo + '" alt="">' : '';
        el.innerHTML = imgHtml + '<div class="card-info"><div class="card-name">' + (p.name || 'Без имени') + '</div><div class="card-dates">' + getDisplayDates(p) + '</div></div>';

        el.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            openSidebar(p.id);
            if (!isEditMode || isMobileDevice()) return;
            draggedCard = p;
            el.classList.add('dragging');
            dragOffsetX = (e.clientX - panX) / scale - p.x;
            dragOffsetY = (e.clientY - panY) / scale - p.y;
        });

        el.addEventListener('touchend', (e) => {
            if (touchMode === 'tap') {
                e.stopPropagation();
                openSidebar(p.id);
            }
        });

        el.addEventListener('mouseenter', () => highlightConnections(p.id));
        el.addEventListener('mouseleave', () => clearHighlightConnections());

        cardsContainer.appendChild(el);
    });
    canvas.style.opacity = '0.999';
    requestAnimationFrame(() => { canvas.style.opacity = '1'; });
    drawLines();
}

function drawLines() {
    linesSvg.innerHTML = '';
    const cardW = 220;
    people.forEach(p => {
        const childEl = cardsContainer.querySelector('.card[data-id="' + p.id + '"]');
        if (p.partner && p.id < p.partner) {
            const spouse = people.find(s => s.id === p.partner);
            if (spouse) {
                const el2 = cardsContainer.querySelector('.card[data-id="' + spouse.id + '"]');
                const w1 = childEl ? childEl.offsetWidth : cardW;
                const w2 = el2 ? el2.offsetWidth : cardW;
                const h1 = childEl ? childEl.offsetHeight : 78;
                const h2 = el2 ? el2.offsetHeight : 78;
                const leftP = p.x <= spouse.x ? p : spouse;
                const rightP = p.x <= spouse.x ? spouse : p;
                const leftW = p.x <= spouse.x ? w1 : w2;
                const leftH = p.x <= spouse.x ? h1 : h2;
                const rightH = p.x <= spouse.x ? h2 : h1;
                createPath('M ' + (leftP.x + leftW) + ' ' + (leftP.y + leftH / 2) + ' L ' + rightP.x + ' ' + (rightP.y + rightH / 2), '#94a3b8', true, new Array(p.id, spouse.id));
            }
        }
        const father = people.find(f => f.id === p.fid);
        const mother = people.find(m => m.id === p.mid);
        const childTopX = p.x + cardW / 2;
        const childTopY = p.y;
        if (father && mother) {
            const fEl = cardsContainer.querySelector('.card[data-id="' + father.id + '"]');
            const mEl = cardsContainer.querySelector('.card[data-id="' + mother.id + '"]');
            let startX, startY;
            if (father.partner === mother.id) {
                const leftP = father.x <= mother.x ? father : mother;
                const rightP = father.x <= mother.x ? mother : father;
                const leftW = (father.x <= mother.x ? fEl : mEl)?.offsetWidth || cardW;
                const leftH = (father.x <= mother.x ? fEl : mEl)?.offsetHeight || 78;
                const rightH = (father.x <= mother.x ? mEl : fEl)?.offsetHeight || 78;
                startX = (leftP.x + leftW + rightP.x) / 2;
                startY = (leftP.y + leftH / 2 + rightP.y + rightH / 2) / 2;
            } else {
                startX = ((father.x + cardW / 2) + (mother.x + cardW / 2)) / 2;
                startY = Math.max(father.y + (fEl ? fEl.offsetHeight : 78), mother.y + (mEl ? mEl.offsetHeight : 78));
            }
            const midY = (startY + childTopY) / 2;
            createPath('M ' + startX + ' ' + startY + ' C ' + startX + ' ' + midY + ', ' + childTopX + ' ' + midY + ', ' + childTopX + ' ' + childTopY, '#94a3b8', false, new Array(p.id, father.id, mother.id));
        } else if (father || mother) {
            const parent = father || mother;
            const pEl = cardsContainer.querySelector('.card[data-id="' + parent.id + '"]');
            const startX = parent.x + cardW / 2;
            const startY = parent.y + (pEl ? pEl.offsetHeight : 78);
            const midY = (startY + childTopY) / 2;
            createPath('M ' + startX + ' ' + startY + ' C ' + startX + ' ' + midY + ', ' + childTopX + ' ' + midY + ', ' + childTopX + ' ' + childTopY, '#94a3b8', false, new Array(p.id, parent.id));
        }
    });
}

function createPath(d, color, dashed, relatedIds) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', '2.5');
    path.setAttribute('fill', 'none');
    if (dashed) path.setAttribute('stroke-dasharray', '6,6');
    if (relatedIds && relatedIds.length) {
        path.dataset.related = relatedIds.join(",");
    }
    linesSvg.appendChild(path);
}

function handlePhotoUpload(event) {
    const file = event.target.files.item(0);
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            const size = 240;
            const c = document.createElement('canvas');
            c.width = size; c.height = size;
            const ctx = c.getContext('2d');
            const minSide = Math.min(img.width, img.height);
            ctx.drawImage(img, (img.width - minSide) / 2, (img.height - minSide) / 2, minSide, minSide, 0, 0, size, size);
            tempPhotoData = c.toDataURL('image/jpeg', 0.8);
            document.getElementById('previewPhoto').src = tempPhotoData;
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

function clearPhoto() {
    tempPhotoData = "";
    document.getElementById('previewPhoto').src = DEFAULT_AVATAR;
}
function openSidebar(id) {
    selectedId = id;
    const p = people.find(item => item.id === id);
    if (!p) return;
    document.querySelectorAll('.card').forEach(c => c.classList.toggle('selected', Number(c.dataset.id) === id));
    document.getElementById('sideTitle').textContent = p.name || 'Карточка человека';
    tempPhotoData = p.photo || "";
    document.getElementById('previewPhoto').src = tempPhotoData || DEFAULT_AVATAR;
    if (isEditMode) {
        document.getElementById('editFields').classList.remove('hidden');
        document.getElementById('photoUploadWrap').classList.remove('hidden');
        document.getElementById('viewFields').classList.add('hidden');
        document.getElementById('inpName').value = p.name || '';
        document.getElementById('inpBirth').value = formatDateRu(p.birthDate || '');
        document.getElementById('inpDeath').value = formatDateRu(p.deathDate || '');
        document.getElementById('inpIsAlive').checked = Boolean(p.isAlive);
        toggleDeathInput();
        document.getElementById('inpGender').value = p.gender || 'male';
        document.getElementById('inpBio').value = p.bio || '';
        fillSelect('inpFather', p.fid, p.id);
        fillSelect('inpMother', p.mid, p.id);
        fillSelect('inpPartner', p.partner, p.id);
        renderPersonTreesCheckboxes(p);
    } else {
        document.getElementById('editFields').classList.add('hidden');
        document.getElementById('photoUploadWrap').classList.add('hidden');
        document.getElementById('viewFields').classList.remove('hidden');
        document.getElementById('viewName').textContent = p.name || 'Не указано';
        document.getElementById('viewDates').textContent = getDisplayDates(p) || 'Не указаны';
        document.getElementById('viewBio').textContent = p.bio || 'Информация пока не добавлена.';
        const rels = new Array();
        const f = people.find(x => x.id === p.fid);
        const m = people.find(x => x.id === p.mid);
        const s = people.find(x => x.id === p.partner);
        const kids = people.filter(x => x.fid === p.id || x.mid === p.id);
        if (f) rels.push("Отец: " + f.name);
        if (m) rels.push("Мать: " + m.name);
        if (s) rels.push("Супруг(а): " + s.name);
        if (kids.length) rels.push("Дети: " + kids.map(k => k.name).join(", "));
        document.getElementById('viewRelations').textContent = rels.length ? rels.join("\n") : "Связи не указаны";
    }
    sidebar.classList.add('open');
}

function fillSelect(inputId, currentVal, excludeId) {
    const inp = document.getElementById(inputId);
    const dl = document.getElementById(inputId.replace('inp', 'list'));
    if (!inp) return;
    const cur = currentVal ? people.find(x => x.id === currentVal) : null;
    inp.value = cur ? (cur.name || '') : '';
    if (dl) {
        dl.innerHTML = '';
        people.forEach(item => {
            if (item.id === excludeId) return;
            const opt = document.createElement('option');
            opt.value = item.name || 'Без имени';
            dl.appendChild(opt);
        });
    }
}

function resolvePersonIdFromInput(inputId, excludeId) {
    const inp = document.getElementById(inputId);
    if (!inp) return null;
    const raw = inp.value.trim();
    if (!raw || raw.startsWith('—')) return null;
    const norm = raw.toLowerCase().replace(/ё/g, 'е');
    const exact = people.find(x => x.id !== excludeId && (x.name || '').trim().toLowerCase().replace(/ё/g, 'е') === norm);
    if (exact) return exact.id;
    const partial = people.find(x => x.id !== excludeId && (x.name || '').toLowerCase().replace(/ё/g, 'е').includes(norm));
    return partial ? partial.id : null;
}

function closeSidebar() {
    selectedId = null;
    sidebar.classList.remove('open');
    document.querySelectorAll('.card').forEach(c => c.classList.remove('selected'));
}
function savePerson() {
    const p = people.find(item => item.id === selectedId);
    if (!p) return;
    const oldPartnerId = p.partner;
    const newPartnerId = resolvePersonIdFromInput('inpPartner', p.id);
    const newFid = resolvePersonIdFromInput('inpFather', p.id);
    const newMid = resolvePersonIdFromInput('inpMother', p.id);

    p.name = document.getElementById('inpName').value.trim() || 'Без имени';
    p.birthDate = document.getElementById('inpBirth').value.trim();
    p.deathDate = document.getElementById('inpDeath').value.trim();
    p.isAlive = document.getElementById('inpIsAlive').checked;
    p.dates = getDisplayDates(p);
    p.gender = document.getElementById('inpGender').value;
    p.fid = newFid;
    p.mid = newMid;
    p.partner = newPartnerId;
    p.bio = document.getElementById('inpBio').value;
    p.photo = tempPhotoData;

    if (oldPartnerId && oldPartnerId !== newPartnerId) {
        const oldSpouse = people.find(s => s.id === oldPartnerId);
        if (oldSpouse && oldSpouse.partner === p.id) oldSpouse.partner = null;
    }
    if (newPartnerId) {
        const spouse = people.find(s => s.id === newPartnerId);
        if (spouse) spouse.partner = p.id;
    }

    if (activeTreeIds.length === 1) {
        syncSingleTreeFromPeople();
    } else {
        const findOnly = (tree, mp) => {
            if (!mp) return null;
            const k = makePersonKey(mp);
            return tree.people.find(x => (k && makePersonKey(x) === k) || x.name === mp.name) || null;
        };
        const findOrClone = (tree, mp) => {
            let found = findOnly(tree, mp);
            if (!found && mp) {
                found = {
                    id: Date.now() + Math.floor(Math.random() * 10000),
                    name: mp.name, gender: mp.gender,
                    birthDate: mp.birthDate, deathDate: mp.deathDate,
                    isAlive: mp.isAlive, dates: mp.dates,
                    bio: mp.bio || "", photo: mp.photo || "",
                    fid: null, mid: null, partner: null,
                    x: mp.x, y: mp.y
                };
                tree.people.push(found);
            }
            return found;
        };
        const fObj = newFid ? people.find(x => x.id === newFid) : null;
        const mObj = newMid ? people.find(x => x.id === newMid) : null;
        const sObj = newPartnerId ? people.find(x => x.id === newPartnerId) : null;
        allTrees.forEach(t => {
            if (!activeTreeIds.includes(t.id)) return;
            const origP = findOnly(t, p);
            if (!origP) return;
            Object.assign(origP, {
                name: p.name, gender: p.gender, birthDate: p.birthDate,
                deathDate: p.deathDate, isAlive: p.isAlive, dates: p.dates,
                bio: p.bio, photo: p.photo
            });
            const origF = findOnly(t, fObj);
            const origM = findOnly(t, mObj);
            const origS = sObj ? findOrClone(t, sObj) : null;
            if (origF) origP.fid = origF.id;
            if (origM) origP.mid = origM.id;
            origP.partner = origS ? origS.id : null;
            if (origS) origS.partner = origP.id;
        });
    }

    syncPersonAcrossTrees(p);
    document.getElementById('sideTitle').textContent = p.name;
    render();
    saveData();
}

function addPerson() {
    const newPerson = {
        id: Date.now(), name: "Новый родственник", gender: "male",
        birthDate: "", deathDate: "", dates: "", bio: "",
        fid: null, mid: null, partner: null, photo: "",
        x: Math.round((300 - panX) / scale), y: Math.round((150 - panY) / scale)
    };
    people.push(newPerson);
    syncSingleTreeFromPeople();
    render();
    openSidebar(newPerson.id);
    saveData();
}

function addChildForCurrent() {
    const parent = people.find(item => item.id === selectedId);
    if (!parent) return;
    const newChild = {
        id: Date.now(), name: "Ребёнок", gender: "male",
        birthDate: "", deathDate: "", dates: "", bio: "",
        fid: parent.gender === 'male' ? parent.id : (parent.partner || null),
        mid: parent.gender === 'female' ? parent.id : (parent.partner || null),
        partner: null, photo: "",
        x: parent.x, y: parent.y + 185
    };
    people.push(newChild);
    syncSingleTreeFromPeople();
    render();
    openSidebar(newChild.id);
    saveData();
}

function deletePerson() {
    if (!selectedId || !confirm('Удалить этого человека из дерева?')) return;
    const idToDelete = selectedId;
    people.forEach(p => {
        if (p.fid === idToDelete) p.fid = null;
        if (p.mid === idToDelete) p.mid = null;
        if (p.partner === idToDelete) p.partner = null;
    });
    const idx = people.findIndex(p => p.id === idToDelete);
    if (idx !== -1) people.splice(idx, 1);
    syncSingleTreeFromPeople();
    closeSidebar();
    render();
    saveData();
}
function updateTransform() {
    canvas.style.transform = 'translate(' + panX + 'px, ' + panY + 'px) scale(' + scale + ')';
}

function centerView() {
    if (!people.length) {
        scale = 1; panX = 100; panY = 60;
        updateTransform();
        return;
    }
    const rect = viewport.getBoundingClientRect();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    people.forEach(p => {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x + 220);
        maxY = Math.max(maxY, p.y + 90);
    });
    const treeW = maxX - minX + 80;
    const treeH = maxY - minY + 80;
    scale = Math.min(Math.max(0.25, Math.min(rect.width / treeW, rect.height / treeH)), 1);
    panX = Math.round((rect.width - (maxX - minX) * scale) / 2 - minX * scale);
    panY = Math.round((rect.height - (maxY - minY) * scale) / 2 - minY * scale);
    canvas.style.transition = 'transform 0.4s ease';
    updateTransform();
    setTimeout(() => { canvas.style.transition = ''; }, 420);
}

viewport.addEventListener('mousedown', (e) => {
    isPanning = true;
    startPanX = e.clientX - panX;
    startPanY = e.clientY - panY;
});

window.addEventListener('mousemove', (e) => {
    if (draggedCard) {
        draggedCard.x = Math.round((e.clientX - panX) / scale - dragOffsetX);
        draggedCard.y = Math.round((e.clientY - panY) / scale - dragOffsetY);
        applySnapAlignment(draggedCard);
        const cardEl = cardsContainer.querySelector('.card[data-id="' + draggedCard.id + '"]');
        if (cardEl) {
            cardEl.style.left = draggedCard.x + 'px';
            cardEl.style.top = draggedCard.y + 'px';
        }
        drawLines();
    } else if (isPanning) {
        panX = e.clientX - startPanX;
        panY = e.clientY - startPanY;
        updateTransform();
    }
});

window.addEventListener('mouseup', () => {
    if (draggedCard) {
        const cardEl = cardsContainer.querySelector('.card[data-id="' + draggedCard.id + '"]');
        if (cardEl) cardEl.classList.remove('dragging');
        guidesSvg.innerHTML = '';
        draggedCard = null;
        saveData();
    }
    isPanning = false;
});

viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const ns = Math.min(Math.max(0.25, scale * (e.deltaY < 0 ? 1.1 : 0.9)), 2.5);
    panX = mx - (mx - panX) * (ns / scale);
    panY = my - (my - panY) * (ns / scale);
    scale = ns;
    updateTransform();
}, { passive: false });

function getTouchDistance(t1, t2) {
    return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
}

viewport.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
        touchMode = 'tap';
        startPanX = e.touches.item(0).clientX - panX;
        startPanY = e.touches.item(0).clientY - panY;
    } else if (e.touches.length === 2) {
        touchMode = 'pinch';
        initialPinchDist = getTouchDistance(e.touches.item(0), e.touches.item(1));
        initialScale = scale;
        pinchCenter = {
            x: (e.touches.item(0).clientX + e.touches.item(1).clientX) / 2,
            y: (e.touches.item(0).clientY + e.touches.item(1).clientY) / 2
        };
    }
}, { passive: true });

viewport.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (e.touches.length === 1 && (touchMode === 'tap' || touchMode === 'pan')) {
        const nx = e.touches.item(0).clientX - startPanX;
        const ny = e.touches.item(0).clientY - startPanY;
        if (Math.abs(nx - panX) > 4 || Math.abs(ny - panY) > 4) touchMode = 'pan';
        panX = nx; panY = ny;
        updateTransform();
    } else if (e.touches.length === 2 && touchMode === 'pinch' && initialPinchDist > 0) {
        const ns = Math.min(Math.max(0.25, initialScale * (getTouchDistance(e.touches.item(0), e.touches.item(1)) / initialPinchDist)), 2.5);
        panX = pinchCenter.x - (pinchCenter.x - panX) * (ns / scale);
        panY = pinchCenter.y - (pinchCenter.y - panY) * (ns / scale);
        scale = ns;
        updateTransform();
    }
}, { passive: false });

viewport.addEventListener('touchend', (e) => {
    if (e.touches.length === 0) setTimeout(() => { touchMode = null; }, 50);
});

window.addEventListener('resize', updateModeUI);
async function exportOfflineHtml() {
    statusEl.textContent = "Сборка файла...";
    try {
        let cssText = "";
        try {
            cssText = await (await fetch("style.css")).text();
        } catch (e) {
            Array.from(document.styleSheets).forEach(s => {
                try { Array.from(s.cssRules).forEach(r => { cssText += r.cssText + "\n"; }); } catch (err) {}
            });
        }
        const safeJson = JSON.stringify(people).replace(/<\/script>/gi, "<\\/script>");
        const js = [
            'const people = ' + safeJson + ';',
            'const SVG_NS = "http://w3.org";',
            'const DEFAULT_AVATAR = "' + DEFAULT_AVATAR + '";',
            'let selectedId = null, scale = 1, panX = 100, panY = 60, isPanning = false, sx = 0, sy = 0;',
            'const vp = document.getElementById("viewport"), cv = document.getElementById("canvas");',
            'const cc = document.getElementById("cards"), ls = document.getElementById("lines"), sb = document.getElementById("sidebar");',
            'const fmt = s => { if (!s) return ""; const a = s.split("-"); return a.length === 3 ? a[2]+"."+a[1]+"."+a[0] : s; };',
            'const dts = p => (p.birthDate||p.deathDate||p.isAlive) ? (fmt(p.birthDate)||"?")+" — "+(p.isAlive?"н.в.":(fmt(p.deathDate)||"?")) : (p.dates||"");',
            'function render(){ cc.innerHTML=""; people.forEach(p=>{ const e=document.createElement("div"); e.className="card"+(p.gender==="female"?" female":"")+(p.id===selectedId?" selected":""); e.style.left=p.x+"px"; e.style.top=p.y+"px"; e.innerHTML="<img class=\\"card-avatar\\" src=\\""+(p.photo||DEFAULT_AVATAR)+"\\"><div class=\\"card-info\\"><div class=\\"card-name\\">"+(p.name||"Без имени")+"</div><div class=\\"card-dates\\">"+dts(p)+"</div></div>"; e.onclick=ev=>{ev.stopPropagation();openSb(p.id);}; cc.appendChild(e); }); ls.innerHTML=""; }',
            'function openSb(id){ selectedId=id; const p=people.find(x=>x.id===id); if(!p)return; document.getElementById("sideTitle").textContent=p.name||"Карточка"; document.getElementById("previewPhoto").src=p.photo||DEFAULT_AVATAR; document.getElementById("viewName").textContent=p.name||""; document.getElementById("viewDates").textContent=dts(p); document.getElementById("viewBio").textContent=p.bio||""; sb.classList.add("open"); }',
            'function closeSidebar(){ selectedId=null; sb.classList.remove("open"); }',
            'vp.onmousedown=e=>{isPanning=true;sx=e.clientX-panX;sy=e.clientY-panY;};',
            'window.onmousemove=e=>{if(isPanning){panX=e.clientX-sx;panY=e.clientY-sy;cv.style.transform="translate("+panX+"px,"+panY+"px) scale("+scale+")";}};',
            'window.onmouseup=()=>{isPanning=false;}; render();'
        ].join("\n");
        const doc = '<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"><title>Семейное дерево</title><style>' + cssText + '</style></head><body>' +
            '<div id="viewport"><div id="canvas"><svg id="lines"></svg><div id="cards"></div></div></div>' +
            '<div id="sidebar"><div class="sidebar-header"><h2 id="sideTitle"></h2><button class="close-btn" onclick="closeSidebar()">×</button></div>' +
            '<div class="profile-photo-wrap"><img id="previewPhoto" class="profile-photo" src=""></div>' +
            '<div id="viewFields"><div id="viewName"></div><div id="viewDates"></div><div id="viewBio"></div></div></div>' +
            '<' + 'script>' + js + '</' + 'script></body></html>';
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([doc], { type: "text/html;charset=utf-8" }));
        a.download = "Семейное_дерево_" + new Date().toISOString().slice(0, 10) + ".html";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(a.href);
        statusEl.textContent = "Оффлайн-файл скачан";
    } catch (err) {
        statusEl.textContent = "Ошибка экспорта";
    }
}

function applyTheme(mode) {
    const isDark = mode === "dark" || (mode === "system" && Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches));
    document.body.classList.toggle("dark-theme", isDark);
}

function changeTheme(mode) {
    localStorage.setItem("familyTreeTheme", mode);
    applyTheme(mode);
}

function recalcRowsVerticalLayout() {
    if (!Array.isArray(people) || !people.length) return;
    const isLargeMode = document.body.classList.contains("large-cards");
    const isPhotosHidden = document.body.classList.contains("hide-photos");
    const sortedByY = [...people].sort((a, b) => (Number(a.y) || 0) - (Number(b.y) || 0));
    const rowGroups = new Array();
    sortedByY.forEach(p => {
        const py = Number(p.y) || 0;
        const last = rowGroups.at(-1);
        if (last && Math.abs(py - last.baseY) <= 40) last.items.push(p);
        else rowGroups.push({ baseY: py, items: new Array(p) });
    });
    let curY = rowGroups.at(0).baseY;
    rowGroups.forEach(g => {
        const hasPh = isLargeMode && !isPhotosHidden && g.items.some(p => Boolean(p.photo && p.photo.trim()));
        g.items.forEach(p => { p.y = Math.round(curY); });
        curY += hasPh ? 330 : 185;
    });
    if (typeof render === "function") {
        render();
        if (typeof centerView === "function") centerView();
    }
}
function applyCardStyle(styleMode) {
    document.body.classList.toggle("large-cards", styleMode === "large");
    recalcRowsVerticalLayout();
}
function applyShowPhotos(show) {
    document.body.classList.toggle("hide-photos", !show);
    recalcRowsVerticalLayout();
}
function changeCardStyle(styleMode) {
    try { localStorage.setItem("familyTreeCardStyle", styleMode); } catch (e) {}
    applyCardStyle(styleMode);
}
(function initCardStyle() {
    let saved = "compact";
    try { saved = localStorage.getItem("familyTreeCardStyle") || "compact"; } catch (e) {}
    applyCardStyle(saved);
})();
function getVerticalStep() {
    return (document.body.classList.contains("large-cards") && !document.body.classList.contains("hide-photos")) ? 330 : 200;
}
function changeShowPhotos(show) {
    try { localStorage.setItem("familyTreeShowPhotos", show ? "1" : "0"); } catch (e) {}
    applyShowPhotos(show);
}
(function initShowPhotos() {
    let show = true;
    try { const raw = localStorage.getItem("familyTreeShowPhotos"); if (raw !== null) show = raw === "1"; } catch (e) {}
    applyShowPhotos(show);
})();
function applyShowGenderStripe(show) {
    document.body.classList.toggle("hide-gender-stripe", !show);
}
function changeShowGenderStripe(show) {
    try { localStorage.setItem("familyTreeShowGenderStripe", show ? "1" : "0"); } catch (e) {}
    applyShowGenderStripe(show);
}
(function initShowGenderStripe() {
    let show = true;
    try { const raw = localStorage.getItem("familyTreeShowGenderStripe"); if (raw !== null) show = raw === "1"; } catch (e) {}
    applyShowGenderStripe(show);
})();

const DEFAULT_TREE_PALETTE = ["#10b981", "#a855f7", "#eab308", "#ef4444", "#22d3ee", "#84cc16", "#c084fc", "#f43f5e"];
function getTreeColorsConfig() {
    try { const raw = localStorage.getItem("familyTreeColors"); if (raw) return JSON.parse(raw); } catch (e) {}
    return {};
}
function saveTreeColorsConfig(cfg) {
    try { localStorage.setItem("familyTreeColors", JSON.stringify(cfg)); } catch (e) {}
}
function openTreeColorsModal() {
    renderTreeColorsList();
    document.getElementById("treeColorsOverlay").classList.remove("hidden");
}
function closeTreeColorsModal() {
    document.getElementById("treeColorsOverlay").classList.add("hidden");
}
function renderTreeColorsList() {
    const box = document.getElementById("treeColorsList");
    if (!box) return;
    box.innerHTML = "";
    const cfg = getTreeColorsConfig();
    allTrees.forEach((t, idx) => {
        const entry = cfg[t.id] || { enabled: false, color: DEFAULT_TREE_PALETTE[idx % DEFAULT_TREE_PALETTE.length] };
        const row = document.createElement("div");
        row.className = "color-row";
        const lbl = document.createElement("label");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = Boolean(entry.enabled);
        cb.onchange = () => toggleTreeColor(t.id, cb.checked);
        lbl.appendChild(cb);
        lbl.appendChild(document.createTextNode(" " + t.name));
        const inp = document.createElement("input");
        inp.type = "color";
        inp.value = entry.color;
        inp.oninput = () => { cb.checked = true; setTreeColorValue(t.id, inp.value); };
        row.appendChild(lbl);
        row.appendChild(inp);
        box.appendChild(row);
    });
}
function toggleTreeColor(treeId, enabled) {
    const cfg = getTreeColorsConfig();
    const idx = allTrees.findIndex(t => t.id === treeId);
    const fb = DEFAULT_TREE_PALETTE[Math.max(0, idx) % DEFAULT_TREE_PALETTE.length];
    cfg[treeId] = { enabled: enabled, color: (cfg[treeId] && cfg[treeId].color) ? cfg[treeId].color : fb };
    saveTreeColorsConfig(cfg);
    render();
}
function setTreeColorValue(treeId, hexColor) {
    const cfg = getTreeColorsConfig();
    cfg[treeId] = { enabled: true, color: hexColor };
    saveTreeColorsConfig(cfg);
    render();
}
function resetTreeColors() {
    saveTreeColorsConfig({});
    renderTreeColorsList();
    render();
}
function isBloodMemberOfTree(person, tree) {
    const pKey = makePersonKey(person);
    const normName = (person.name || "").trim().toLowerCase();
    const findInTree = (t) => t.people.find(item => pKey ? makePersonKey(item) === pKey : (item.name || "").trim().toLowerCase() === normName);
    const found = findInTree(tree);
    if (!found) return false;
    const spouse = found.partner ? tree.people.find(s => s.id === found.partner) : null;
    if (found.fid || found.mid) {
        if (spouse && ((found.fid && found.fid === spouse.fid) || (found.mid && found.mid === spouse.mid))) return false;
        const withParents = allTrees.filter(t => { const m = findInTree(t); return m && (m.fid || m.mid); });
        if (withParents.length > 1) {
            const score = (t) => {
                const m = findInTree(t);
                const sib = t.people.filter(c => (m.fid && c.fid === m.fid) || (m.mid && c.mid === m.mid)).length;
                const f = m.fid ? t.people.find(x => x.id === m.fid) : null;
                const mo = m.mid ? t.people.find(x => x.id === m.mid) : null;
                return sib * 2 + ((f && (f.fid || f.mid) ? 1 : 0) + (mo && (mo.fid || mo.mid) ? 1 : 0)) * 3;
            };
            if (score(tree) < Math.max(...withParents.map(score))) return false;
        }
        return true;
    }
    if (spouse && (spouse.fid || spouse.mid)) return false;
    const kids = tree.people.filter(c => c.fid === found.id || c.mid === found.id);
    if (kids.length > 0 && found.partner && allTrees.some(o => o.id !== tree.id && (() => { const m = findInTree(o); return m && (m.fid || m.mid); })())) return false;
    return true;
}
function getPersonTreeColors(p) {
    const cfg = getTreeColorsConfig();
    return allTrees.filter(t => cfg[t.id] && cfg[t.id].enabled && isBloodMemberOfTree(p, t)).map(t => cfg[t.id].color);
}
function openSettings() {
    const el = (id) => document.getElementById(id);
    if (el("themeSelect")) el("themeSelect").value = localStorage.getItem("familyTreeTheme") || "system";
    if (el("cardStyleSelect")) el("cardStyleSelect").value = localStorage.getItem("familyTreeCardStyle") || "compact";
    if (el("showPhotosCheck")) el("showPhotosCheck").checked = (localStorage.getItem("familyTreeShowPhotos") ?? "1") === "1";
    if (el("showGenderStripeCheck")) el("showGenderStripeCheck").checked = (localStorage.getItem("familyTreeShowGenderStripe") ?? "1") === "1";
    el("settingsOverlay").classList.remove("hidden");
}
function closeSettings() { document.getElementById("settingsOverlay").classList.add("hidden"); }
(function initTheme() {
    applyTheme(localStorage.getItem("familyTreeTheme") || "system");
    if (window.matchMedia) window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
        if ((localStorage.getItem("familyTreeTheme") || "system") === "system") applyTheme("system");
    });
})();
function openTreesModal() {
    renderTreesList();
    const addBox = document.getElementById('addTreeBox');
    if (addBox) addBox.classList.toggle('hidden', !isEditMode);
    document.getElementById('treesOverlay').classList.remove('hidden');
}
function closeTreesModal() { document.getElementById('treesOverlay').classList.add('hidden'); }
function renderTreesList() {
    const box = document.getElementById('treesList');
    box.innerHTML = '';
    allTrees.forEach(t => {
        const checked = activeTreeIds.includes(t.id) ? 'checked' : '';
        const delBtn = (isEditMode && allTrees.length > 1)
            ? '<button class="danger" style="padding:4px 8px;font-size:12px;" onclick="deleteTree(\'' + t.id + '\')">✕</button>' : '';
        const row = document.createElement('div');
        row.className = 'tree-item';
        row.innerHTML = '<label><input type="checkbox" ' + checked + ' onchange="toggleTreeSelection(\'' + t.id + '\', this.checked)"> ' + t.name + ' <span style="color:#64748b;font-size:12px;">(' + t.people.length + ')</span></label>' + delBtn;
        box.appendChild(row);
    });
}
function toggleTreeSelection(id, isChecked) {
    if (isChecked) { if (!activeTreeIds.includes(id)) activeTreeIds.push(id); }
    else { if (activeTreeIds.length <= 1) { renderTreesList(); return; } activeTreeIds = activeTreeIds.filter(x => x !== id); }
    applyActiveTrees();
}
function createNewTree() {
    const inp = document.getElementById('newTreeName');
    const name = inp.value.trim();
    if (!name) return;
    const newId = 'tree_' + Date.now();
    allTrees.push({ id: newId, name: name, people: new Array() });
    activeTreeIds = new Array(newId);
    inp.value = '';
    applyActiveTrees();
    renderTreesList();
    saveData();
}
function deleteTree(id) {
    if (allTrees.length <= 1 || !confirm('Удалить эту родословную?')) return;
    allTrees = allTrees.filter(t => t.id !== id);
    activeTreeIds = activeTreeIds.filter(x => x !== id);
    if (!activeTreeIds.length) activeTreeIds = new Array(allTrees.at(0).id);
    applyActiveTrees();
    renderTreesList();
    saveData();
}
function extractBirthYear(p) {
    const m = (p.birthDate || p.dates || "").trim().match(/\b(1[789]\d{2}|20\d{2})\b/);
    return m ? m.at(0) : "";
}
function makePersonKey(p) {
    const n = (p.name || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
    if (!n) return "";
    const y = extractBirthYear(p);
    return y ? (n + "|" + y) : n;
}
function applyActiveTrees() {
    try { localStorage.setItem("familyTreeActiveIds", JSON.stringify(activeTreeIds)); } catch (err) {}
    const btnTrees = document.getElementById('btnTrees');
    const selectedTrees = allTrees.filter(t => activeTreeIds.includes(t.id));
    if (!selectedTrees.length) return;
    if (selectedTrees.length === 1) {
        const single = selectedTrees.at(0);
        if (btnTrees) btnTrees.textContent = "🌳 " + single.name;
        const viewList = single.people.map(p => ({ ...p }));
        let tempId = -1;
        single.people.forEach(p => {
            if (p.partner && !viewList.some(x => x.id === p.partner)) {
                const pKey = makePersonKey(p);
                const normName = (p.name || "").trim().toLowerCase();
                for (const other of allTrees) {
                    if (other.id === single.id) continue;
                    const matchDirect = other.people.find(item => item.id === p.partner);
                    const matchOther = other.people.find(item => pKey ? makePersonKey(item) === pKey : (item.name || "").trim().toLowerCase() === normName);
                    const ext = (matchOther && matchOther.partner) ? other.people.find(s => s.id === matchOther.partner) : matchDirect;
                    if (ext) {
                        const sKey = makePersonKey(ext);
                        if (!viewList.some(v => (sKey && makePersonKey(v) === sKey) || (v.name || "").trim().toLowerCase() === (ext.name || "").trim().toLowerCase())) {
                            const guestId = tempId--;
                            const localP = viewList.find(v => v.id === p.id);
                            if (localP) localP.partner = guestId;
                            viewList.push({ ...ext, id: guestId, fid: null, mid: null, partner: p.id, x: p.x + 255, y: p.y });
                        }
                        break;
                    }
                }
            }
        });
        people = normalizePeopleData(viewList);
        closeSidebar();
        render();
        centerView();
        return;
    }
    if (btnTrees) btnTrees.textContent = "🌳 Объединено (" + selectedTrees.length + ")";
    if (isEditMode) { isEditMode = false; updateModeUI(); }
    const mergedList = new Array(), keyToMerged = new Map(), oldIdToMerged = new Map(), rawIdToMerged = new Map();
    let nextId = 1;
    selectedTrees.forEach((tree, tIdx) => {
        tree.people.forEach(p => {
            const uid = tree.id + "_" + p.id, key = makePersonKey(p);
            if (key && keyToMerged.has(key)) {
                const ex = keyToMerged.get(key);
                oldIdToMerged.set(uid, ex.id);
                if (!rawIdToMerged.has(p.id)) rawIdToMerged.set(p.id, ex.id);
                if (!ex.photo && p.photo) ex.photo = p.photo;
                if (!ex.birthDate && p.birthDate) ex.birthDate = p.birthDate;
                if (!ex.deathDate && p.deathDate) ex.deathDate = p.deathDate;
                if (p.isAlive) ex.isAlive = true;
                if (p.bio && (!ex.bio || !ex.bio.includes(p.bio))) ex.bio = ex.bio ? (ex.bio + "\n\n[" + tree.name + "]: " + p.bio) : p.bio;
            } else {
                const copy = { id: nextId++, name: p.name, gender: p.gender, birthDate: p.birthDate, deathDate: p.deathDate, isAlive: p.isAlive, dates: p.dates, bio: p.bio || "", photo: p.photo || "", fid: null, mid: null, partner: null, x: p.x + tIdx * 650, y: p.y };
                mergedList.push(copy);
                oldIdToMerged.set(uid, copy.id);
                if (!rawIdToMerged.has(p.id)) rawIdToMerged.set(p.id, copy.id);
                if (key) keyToMerged.set(key, copy);
            }
        });
    });
    const resolveRef = (tid, rid) => rid ? (oldIdToMerged.get(tid + "_" + rid) || rawIdToMerged.get(rid) || null) : null;
    selectedTrees.forEach(tree => tree.people.forEach(p => {
        const mp = mergedList.find(x => x.id === oldIdToMerged.get(tree.id + "_" + p.id));
        if (!mp) return;
        if (p.fid && !mp.fid) mp.fid = resolveRef(tree.id, p.fid);
        if (p.mid && !mp.mid) mp.mid = resolveRef(tree.id, p.mid);
        if (p.partner && !mp.partner) mp.partner = resolveRef(tree.id, p.partner);
    }));
    people = normalizePeopleData(mergedList);
    closeSidebar();
    autoLayout(true);
}
function highlightConnections(personId) {
    const p = people.find(x => x.id === personId);
    if (!p) return;
    const rel = new Set([p.id]);
    if (p.fid) rel.add(p.fid);
    if (p.mid) rel.add(p.mid);
    if (p.partner) rel.add(p.partner);
    people.forEach(c => { if (c.fid === p.id || c.mid === p.id) rel.add(c.id); });
    canvas.classList.add('has-hover');
    cardsContainer.querySelectorAll('.card').forEach(c => c.classList.toggle('highlighted', rel.has(Number(c.dataset.id))));
    linesSvg.querySelectorAll('path').forEach(pt => {
        const ids = (pt.dataset.related || "").split(",").map(Number);
        pt.classList.toggle('highlighted', ids.includes(p.id) || Boolean(p.fid && p.mid && ids.length === 2 && ids.includes(p.fid) && ids.includes(p.mid)));
    });
}
function clearHighlightConnections() {
    canvas.classList.remove('has-hover');
    cardsContainer.querySelectorAll('.card.highlighted').forEach(c => c.classList.remove('highlighted'));
    linesSvg.querySelectorAll('path.highlighted').forEach(p => p.classList.remove('highlighted'));
}
function renderPersonTreesCheckboxes(person) {
    const box = document.getElementById('inpPersonTrees');
    if (!box) return;
    box.innerHTML = '';
    const pKey = makePersonKey(person);
    allTrees.forEach(t => {
        const isCur = activeTreeIds.length === 1 && activeTreeIds.at(0) === t.id;
        const exists = isCur || t.people.some(it => pKey ? makePersonKey(it) === pKey : (it.name || "").trim().toLowerCase() === (person.name || "").trim().toLowerCase());
        const lbl = document.createElement('label');
        lbl.style.cssText = 'display:flex; align-items:center; gap:8px; margin:0; font-weight:400; cursor:pointer; font-size:13px;';
        lbl.innerHTML = '<input type="checkbox" value="' + t.id + '" ' + (exists ? 'checked' : '') + ' style="width:auto; margin:0;"> ' + t.name;
        box.appendChild(lbl);
    });
}
function syncPersonAcrossTrees(person) {
    const box = document.getElementById('inpPersonTrees');
    if (!box) return;
    const checked = Array.from(box.querySelectorAll('input[type="checkbox"]:checked')).map(cb => cb.value);
    const pKey = makePersonKey(person);
    const normName = (person.name || "").trim().toLowerCase();
    allTrees.forEach(t => {
        const isCur = activeTreeIds.length === 1 && activeTreeIds.at(0) === t.id;
        const idx = t.people.findIndex(it => isCur ? it.id === person.id : (pKey ? makePersonKey(it) === pKey : (it.name || "").trim().toLowerCase() === normName));
        if (checked.includes(t.id)) {
            if (idx === -1) t.people.push({ id: Date.now() + Math.floor(Math.random() * 1000), name: person.name, gender: person.gender, birthDate: person.birthDate, deathDate: person.deathDate, isAlive: person.isAlive, dates: person.dates, bio: person.bio, photo: person.photo, fid: null, mid: null, partner: null, x: person.x, y: person.y });
            else if (!isCur) {
                const tg = t.people.at(idx);
                Object.assign(tg, { name: person.name, gender: person.gender, birthDate: person.birthDate, deathDate: person.deathDate, isAlive: person.isAlive, dates: person.dates, bio: person.bio });
                if (person.photo) tg.photo = person.photo;
            }
        } else if (!isCur && idx !== -1) {
            const remId = t.people.at(idx).id;
            t.people.forEach(m => { if (m.fid === remId) m.fid = null; if (m.mid === remId) m.mid = null; if (m.partner === remId) m.partner = null; });
            t.people.splice(idx, 1);
        }
    });
}
['inpFather', 'inpMother', 'inpPartner', 'inpGender'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', () => { if (isEditMode && selectedId) savePerson(); });
});
updateModeUI();
updateTransform();
loadData();
