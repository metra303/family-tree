const GITHUB_OWNER = "metra303";
const GITHUB_REPO = "family-tree";
const DATA_PATH = "data.json";
const TOKEN_BASE64 = "NDFWVWdmYmtSNVhUU1ZZU1Y0VFl0b2szVWE2bmZ4U0FuVzU0YjM2YjBCVDdQZjNSaThYdzhGRkU2ZzBfMWRkMTVpT1hWbWlmMFFWT0hESkIxMV90YXBfYnVodGln";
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

let saveQueue = Promise.resolve();

function saveData() {
    saveQueue = saveQueue.then(() => saveDataInternal()).catch(err => console.error(err));
    return saveQueue;
}

async function saveDataInternal(retryLeft = 1) {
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
        } else if (res.status === 409 && retryLeft > 0) {
            await new Promise(r => setTimeout(r, 400));
            return saveDataInternal(retryLeft - 1);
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

    // Выставляем Y для каждого ряда: большой шаг только если в ряду реально есть карточки с фото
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
    // Центрируем пары над единственным ребёнком (включая НР4+5 и НР6..9), синхронно сдвигая нижнюю ветку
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

    // Финальная доводка сверху вниз для единственных детей (чтобы НР3 встал строго под центром НР4+5)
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

    // Финальная защита от наложения карточек в каждом ряду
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
        const imgHtml = hasPhoto
            ? '<img class="card-avatar" src="' + resolveImgSrc(p.photo) + '" alt="" loading="lazy" decoding="async">'
            : '';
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

let cropImg = null;
let cropZoom = 1, cropBaseScale = 1, cropX = 0, cropY = 0;
let cropDragging = false, cropStartX = 0, cropStartY = 0;

function ensureCropModal() {
    if (document.getElementById('cropOverlay')) return;
    const ov = document.createElement('div');
    ov.id = 'cropOverlay';
    ov.className = 'crop-overlay hidden';
    ov.innerHTML =
        '<div class="crop-box">' +
            '<h3 class="crop-title">Настройка портрета</h3>' +
            '<div id="cropStage" class="crop-stage">' +
                '<img id="cropPreviewImg" src="" alt="" draggable="false">' +
                '<div class="crop-guide"></div>' +
            '</div>' +
            '<div class="crop-zoom-row">' +
                '<span>Масштаб</span>' +
                '<input id="cropZoomRange" type="range" min="1" max="4" step="0.01" value="1">' +
            '</div>' +
            '<div class="crop-actions">' +
                '<button type="button" id="cropCancelBtn" class="secondary">Отмена</button>' +
                '<button type="button" id="cropApplyBtn">Применить</button>' +
            '</div>' +
        '</div>';
    document.body.appendChild(ov);

    const stage = document.getElementById('cropStage');
    const zoomInp = document.getElementById('cropZoomRange');

    zoomInp.addEventListener('input', () => {
        setCropZoom(parseFloat(zoomInp.value) || 1);
    });
    stage.addEventListener('wheel', e => {
        e.preventDefault();
        const next = Math.min(4, Math.max(1, cropZoom * (e.deltaY < 0 ? 1.08 : 0.92)));
        zoomInp.value = next.toFixed(2);
        setCropZoom(next);
    }, { passive: false });

    stage.addEventListener('mousedown', e => {
        if (!cropImg) return;
        cropDragging = true;
        cropStartX = e.clientX - cropX;
        cropStartY = e.clientY - cropY;
        stage.classList.add('dragging');
    });
    window.addEventListener('mousemove', e => {
        if (!cropDragging) return;
        cropX = e.clientX - cropStartX;
        cropY = e.clientY - cropStartY;
        clampAndRenderCrop();
    });
    window.addEventListener('mouseup', () => {
        cropDragging = false;
        stage.classList.remove('dragging');
    });

    stage.addEventListener('touchstart', e => {
        if (e.touches.length === 1 && cropImg) {
            cropDragging = true;
            cropStartX = e.touches[0].clientX - cropX;
            cropStartY = e.touches[0].clientY - cropY;
        }
    }, { passive: true });
    stage.addEventListener('touchmove', e => {
        if (e.touches.length === 1 && cropDragging) {
            e.preventDefault();
            cropX = e.touches[0].clientX - cropStartX;
            cropY = e.touches[0].clientY - cropStartY;
            clampAndRenderCrop();
        }
    }, { passive: false });
    stage.addEventListener('touchend', () => { cropDragging = false; });

    document.getElementById('cropCancelBtn').addEventListener('click', closeCropModal);
    document.getElementById('cropApplyBtn').addEventListener('click', applyCropPhoto);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !ov.classList.contains('hidden')) closeCropModal();
    });
}

function setCropZoom(newZoom) {
    if (!cropImg) return;
    const oldScale = cropBaseScale * cropZoom;
    const newScale = cropBaseScale * newZoom;
    cropX = 120 - (120 - cropX) * (newScale / oldScale);
    cropY = 120 - (120 - cropY) * (newScale / oldScale);
    cropZoom = newZoom;
    clampAndRenderCrop();
}

function clampAndRenderCrop() {
    if (!cropImg) return;
    const s = cropBaseScale * cropZoom;
    const w = cropImg.width * s;
    const h = cropImg.height * s;
    cropX = Math.min(0, Math.max(240 - w, cropX));
    cropY = Math.min(0, Math.max(240 - h, cropY));
    const el = document.getElementById('cropPreviewImg');
    if (el) {
        el.style.width = cropImg.width + 'px';
        el.style.height = cropImg.height + 'px';
        el.style.transform = 'translate(' + cropX + 'px, ' + cropY + 'px) scale(' + s + ')';
    }
}

function closeCropModal() {
    const ov = document.getElementById('cropOverlay');
    if (ov) ov.classList.add('hidden');
    cropImg = null;
}

async function applyCropPhoto() {
    if (!cropImg) return;
    const size = 240;
    const s = cropBaseScale * cropZoom;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    c.getContext('2d').drawImage(cropImg, -cropX / s, -cropY / s, size / s, size / s, 0, 0, size, size);
    const dataUrl = c.toDataURL('image/jpeg', 0.8);
    closeCropModal();
    statusEl.textContent = "Загрузка портрета...";
    try {
        const fileName = "avatar_" + (selectedId || "p") + "_" + Date.now() + ".jpg";
        const savedPath = await uploadGalleryImageToGitHub(dataUrl, fileName);
        tempPhotoData = savedPath;
        document.getElementById('previewPhoto').src = resolveImgSrc(savedPath);
        statusEl.textContent = "Портрет загружен";
    } catch (err) {
        console.error(err);
        tempPhotoData = dataUrl;
        document.getElementById('previewPhoto').src = dataUrl;
        statusEl.textContent = "Ошибка загрузки портрета";
    }
}

function handlePhotoUpload(event) {
    const file = event.target.files.item(0);
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            ensureCropModal();
            cropImg = img;
            cropBaseScale = 240 / Math.min(img.width, img.height);
            cropZoom = 1;
            cropX = (240 - img.width * cropBaseScale) / 2;
            cropY = (240 - img.height * cropBaseScale) / 2;
            document.getElementById('cropPreviewImg').src = e.target.result;
            document.getElementById('cropZoomRange').value = '1';
            clampAndRenderCrop();
            document.getElementById('cropOverlay').classList.remove('hidden');
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
    event.target.value = '';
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
    tempGalleryData = Array.isArray(p.gallery) ? [...p.gallery] : [];
    renderGalleryUI(p);
    document.getElementById('previewPhoto').src = resolveImgSrc(tempPhotoData) || DEFAULT_AVATAR;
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
    const listId = inputId.replace('inp', 'list');
    const dl = document.getElementById(listId);
    if (!inp) return;

    const currentPerson = currentVal ? people.find(x => x.id === currentVal) : null;
    inp.value = currentPerson ? (currentPerson.name || '') : '';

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
    p.gallery = [...tempGalleryData];

    if (oldPartnerId && oldPartnerId !== newPartnerId) {
        const oldSpouse = people.find(s => s.id === oldPartnerId);
        if (oldSpouse && oldSpouse.partner === p.id) oldSpouse.partner = null;
    }
    if (newPartnerId) {
        const spouse = people.find(s => s.id === newPartnerId);
        if (spouse) spouse.partner = p.id;
    }

    if (activeTreeIds.length === 1) {
        const curTree = allTrees.find(t => t.id === activeTreeIds.at(0));
        if (curTree) {
            const orig = curTree.people.find(x => x.id === p.id);
            if (orig) Object.assign(orig, p);
        }
    } else {
        const findOrClone = (tree, mergedPerson) => {
            if (!mergedPerson) return null;
            const k = makePersonKey(mergedPerson);
            let found = tree.people.find(x => (k && makePersonKey(x) === k) || x.name === mergedPerson.name);
            if (!found) {
                found = {
                    id: Date.now() + Math.floor(Math.random() * 10000),
                    name: mergedPerson.name, gender: mergedPerson.gender,
                    birthDate: mergedPerson.birthDate, deathDate: mergedPerson.deathDate,
                    isAlive: mergedPerson.isAlive, dates: mergedPerson.dates,
                    bio: mergedPerson.bio || "", photo: mergedPerson.photo || "",
                    fid: null, mid: null, partner: null,
                    x: mergedPerson.x, y: mergedPerson.y
                };
                tree.people.push(found);
            }
            return found;
        };

        const findOnly = (tree, mergedPerson) => {
            if (!mergedPerson) return null;
            const k = makePersonKey(mergedPerson);
            return tree.people.find(x => (k && makePersonKey(x) === k) || x.name === mergedPerson.name) || null;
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
                bio: p.bio, photo: p.photo,
                gallery: Array.isArray(p.gallery) ? [...p.gallery] : []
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

function isMediaPathUsedAnywhere(filePath) {
    if (!filePath) return false;
    return allTrees.some(t =>
        (t.people || []).some(person =>
            person.photo === filePath ||
            (Array.isArray(person.gallery) && person.gallery.includes(filePath))
        )
    );
}

async function deletePerson() {
    if (!selectedId || !confirm('Удалить этого человека из дерева?')) return;
    const idToDelete = selectedId;
    const target = people.find(p => p.id === idToDelete);
    const mediaToCheck = new Set();
    if (target) {
        if (target.photo && target.photo.startsWith("gallery/")) {
            mediaToCheck.add(target.photo);
        }
        if (Array.isArray(target.gallery)) {
            target.gallery.forEach(src => {
                if (src && src.startsWith("gallery/")) mediaToCheck.add(src);
            });
        }
    }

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
    await saveData();

    for (const filePath of mediaToCheck) {
        if (!isMediaPathUsedAnywhere(filePath)) {
            localImageCache.delete(filePath);
            await deleteGalleryImageFromGitHub(filePath);
        }
    }
}

let transformRafId = null;
let moveIdleTimer = null;

function applyTransformNow() {
    transformRafId = null;
    canvas.style.transform = 'translate3d(' + panX + 'px, ' + panY + 'px, 0) scale(' + scale + ')';
    canvas.classList.toggle('zoomed-out', scale < 0.45);
}

function updateTransform() {
    canvas.classList.add('is-moving');
    clearTimeout(moveIdleTimer);
    moveIdleTimer = setTimeout(() => {
        canvas.classList.remove('is-moving');
    }, 120);
    if (!transformRafId) {
        transformRafId = requestAnimationFrame(applyTransformNow);
    }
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
    scale = Math.min(Math.max(0.12, Math.min(rect.width / treeW, rect.height / treeH)), 1);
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
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
    const newScale = Math.min(Math.max(0.12, scale * zoomFactor), 2.5);

    panX = mouseX - (mouseX - panX) * (newScale / scale);
    panY = mouseY - (mouseY - panY) * (newScale / scale);
    scale = newScale;

    updateTransform();
}, { passive: false });

function getTouchDistance(t1, t2) {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.sqrt(dx * dx + dy * dy);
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
        if (Math.abs(nx - panX) > 4 || Math.abs(ny - panY) > 4) {
            touchMode = 'pan';
        }
        panX = nx;
        panY = ny;
        updateTransform();
    } else if (e.touches.length === 2 && touchMode === 'pinch') {
        const currentDist = getTouchDistance(e.touches.item(0), e.touches.item(1));
        if (initialPinchDist > 0) {
            const newScale = Math.min(Math.max(0.12, initialScale * (currentDist / initialPinchDist)), 2.5);
            const ratio = newScale / scale;
            panX = pinchCenter.x - (pinchCenter.x - panX) * ratio;
            panY = pinchCenter.y - (pinchCenter.y - panY) * ratio;
            scale = newScale;
            updateTransform();
        }
    }
}, { passive: false });

viewport.addEventListener('touchend', (e) => {
    if (e.touches.length === 0) {
        setTimeout(() => { touchMode = null; }, 50);
    }
});

window.addEventListener('resize', updateModeUI);
async function inlineImageForOffline(src, cache) {
    if (!src || src.startsWith("data:")) return src || "";
    if (cache.has(src)) return cache.get(src);
    try {
        const res = await fetch(src + (src.includes("?") ? "&" : "?") + "t=" + Date.now());
        if (!res.ok) return src;
        const blob = await res.blob();
        const dataUrl = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = reject;
            r.readAsDataURL(blob);
        });
        cache.set(src, dataUrl);
        return dataUrl;
    } catch (e) {
        return src;
    }
}

async function exportOfflineHtml() {
    statusEl.textContent = "Сборка оффлайн-файла...";
    try {
        let cssText = "";
        try {
            const cssRes = await fetch("style.css?t=" + Date.now());
            cssText = await cssRes.text();
        } catch (e) {
            Array.from(document.styleSheets).forEach(sheet => {
                try {
                    Array.from(sheet.cssRules).forEach(r => { cssText += r.cssText + "\n"; });
                } catch (err) {}
            });
        }
        cssText += "\n" +
            ".gallery-section{margin-top:14px;}" +
            ".gallery-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:6px;}" +
            ".gallery-thumb-wrap{position:relative;aspect-ratio:1/1;border-radius:8px;overflow:hidden;background:#e2e8f0;}" +
            ".gallery-thumb{width:100%;height:100%;object-fit:cover;display:block;cursor:zoom-in;}" +
            ".lightbox-overlay{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.92);display:flex;align-items:center;justify-content:center;overflow:hidden;touch-action:none;user-select:none;}" +
            ".lightbox-overlay.hidden{display:none;}" +
            ".lightbox-img{max-width:92vw;max-height:92vh;object-fit:contain;transform-origin:center center;cursor:grab;will-change:transform;}" +
            ".lightbox-img.dragging{cursor:grabbing;}" +
            ".lightbox-close{position:fixed;top:16px;right:20px;z-index:10000;width:40px;height:40px;padding:0;margin:0;border:none;border-radius:50%;background:rgba(255,255,255,0.16);color:#fff;font-size:26px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;}";

        const imgCache = new Map();
        const uniqueUrls = Array.from(new Set(
            people.flatMap(p => [
                p.photo,
                ...(Array.isArray(p.gallery) ? p.gallery : [])
            ]).filter(src => src && !src.startsWith("data:"))
        ));

        let loadedCount = 0;
        const totalUrls = uniqueUrls.length;
        statusEl.textContent = "Упаковка фото (0/" + totalUrls + ")...";

        const concurrency = 8;
        let nextUrlIdx = 0;
        async function worker() {
            while (nextUrlIdx < totalUrls) {
                const src = uniqueUrls[nextUrlIdx++];
                await inlineImageForOffline(src, imgCache);
                loadedCount++;
                statusEl.textContent = "Упаковка фото (" + loadedCount + "/" + totalUrls + ")...";
            }
        }
        await Promise.all(
            Array.from({ length: Math.min(concurrency, totalUrls) }, () => worker())
        );

        const exportPeople = people.map(p => ({
            ...p,
            photo: p.photo ? (imgCache.get(p.photo) || p.photo) : "",
            gallery: Array.isArray(p.gallery)
                ? p.gallery.filter(Boolean).map(src => imgCache.get(src) || src)
                : []
        }));

        const safeDataJson = JSON.stringify(exportPeople).replace(/<\/script>/gi, "<\\/script>");
        const scriptLines = new Array(
            'const SVG_NS = "http://www." + "w3.org" + "/2000/svg";',
            'const DEFAULT_AVATAR = "data:image/svg+xml;utf8,<svg xmlns=\'" + SVG_NS + "\' viewBox=\'0 0 100 100\'><rect width=\'100\' height=\'100\' fill=\'%23cbd5e1\'/><circle cx=\'50\' cy=\'38\' r=\'18\' fill=\'%23ffffff\'/><path d=\'M20 88 C20 65, 80 65, 80 88\' fill=\'%23ffffff\'/></svg>";',
            'const people = ' + safeDataJson + ';',
            'let selectedId = null, scale = 1, panX = 100, panY = 60;',
            'let isPanning = false, startPanX = 0, startPanY = 0, initialPinchDist = 0, initialScale = 1;',
            'let lbScale = 1, lbX = 0, lbY = 0, lbDrag = false, lbMoved = false, lbSx = 0, lbSy = 0, lbPinch = 0, lbPinchSc = 1;',
            'const viewport = document.getElementById("viewport");',
            'const canvas = document.getElementById("canvas");',
            'const cardsContainer = document.getElementById("cards");',
            'const linesSvg = document.getElementById("lines");',
            'const sidebar = document.getElementById("sidebar");',
            'function formatDateRu(s) { if (!s) return ""; const p = s.split("-"); return p.length === 3 ? p.at(2) + "." + p.at(1) + "." + p.at(0) : s; }',
            'function getDisplayDates(p) { if (p.birthDate || p.deathDate || p.isAlive) { const b = formatDateRu(p.birthDate) || "?"; return p.isAlive ? b + " — н.в." : b + " — " + (p.deathDate ? formatDateRu(p.deathDate) : "?"); } return p.dates || ""; }',
            'function render() {',
            '  cardsContainer.innerHTML = "";',
            '  people.forEach(p => {',
            '    const hasPhoto = Boolean(p.photo && p.photo.trim());',
            '    const el = document.createElement("div");',
            '    el.className = "card" + (p.gender === "female" ? " female" : "") + (p.id === selectedId ? " selected" : "") + (!hasPhoto ? " no-photo" : "");',
            '    el.style.left = p.x + "px"; el.style.top = p.y + "px"; el.dataset.id = p.id;',
            '    const imgHtml = hasPhoto ? "<img class=\\"card-avatar\\" src=\\"" + p.photo + "\\">" : "";',
            '    el.innerHTML = imgHtml + "<div class=\\"card-info\\"><div class=\\"card-name\\">" + (p.name || "Без имени") + "</div><div class=\\"card-dates\\">" + getDisplayDates(p) + "</div></div>";',
            '    el.addEventListener("click", (e) => { e.stopPropagation(); openSidebar(p.id); });',
            '    cardsContainer.appendChild(el);',
            '  });',
            '  drawLines();',
            '}',
            'function createPath(d, color, dashed) {',
            '  const path = document.createElementNS(SVG_NS, "path");',
            '  path.setAttribute("d", d); path.setAttribute("stroke", color); path.setAttribute("stroke-width", "2.5"); path.setAttribute("fill", "none");',
            '  if (dashed) path.setAttribute("stroke-dasharray", "6,6");',
            '  linesSvg.appendChild(path);',
            '}',
            'function drawLines() {',
            '  linesSvg.innerHTML = ""; const cardW = 220;',
            '  people.forEach(p => {',
            '    const childEl = cardsContainer.querySelector(".card[data-id=\\"" + p.id + "\\"]");',
            '    if (p.partner && p.id < p.partner) {',
            '      const s = people.find(x => x.id === p.partner);',
            '      if (s) {',
            '        const el2 = cardsContainer.querySelector(".card[data-id=\\"" + s.id + "\\"]");',
            '        const h1 = childEl ? childEl.offsetHeight : 78, h2 = el2 ? el2.offsetHeight : 78;',
            '        const lP = p.x <= s.x ? p : s, rP = p.x <= s.x ? s : p;',
            '        const lH = p.x <= s.x ? h1 : h2, rH = p.x <= s.x ? h2 : h1;',
            '        createPath("M " + (lP.x + cardW) + " " + (lP.y + lH / 2) + " L " + rP.x + " " + (rP.y + rH / 2), "#94a3b8", true);',
            '      }',
            '    }',
            '    const f = people.find(x => x.id === p.fid), m = people.find(x => x.id === p.mid);',
            '    const cX = p.x + cardW / 2, cY = p.y;',
            '    if (f && m) {',
            '      const fEl = cardsContainer.querySelector(".card[data-id=\\"" + f.id + "\\"]"), mEl = cardsContainer.querySelector(".card[data-id=\\"" + m.id + "\\"]");',
            '      let sX, sY;',
            '      if (f.partner === m.id) {',
            '        const lP = f.x <= m.x ? f : m, rP = f.x <= m.x ? m : f;',
            '        const lH = (f.x <= m.x ? fEl : mEl)?.offsetHeight || 78, rH = (f.x <= m.x ? mEl : fEl)?.offsetHeight || 78;',
            '        sX = (lP.x + cardW + rP.x) / 2; sY = (lP.y + lH / 2 + rP.y + rH / 2) / 2;',
            '      } else {',
            '        sX = ((f.x + cardW / 2) + (m.x + cardW / 2)) / 2;',
            '        sY = Math.max(f.y + (fEl ? fEl.offsetHeight : 78), m.y + (mEl ? mEl.offsetHeight : 78));',
            '      }',
            '      const midY = (sY + cY) / 2;',
            '      createPath("M " + sX + " " + sY + " C " + sX + " " + midY + ", " + cX + " " + midY + ", " + cX + " " + cY, "#94a3b8", false);',
            '    } else if (f || m) {',
            '      const par = f || m, pEl = cardsContainer.querySelector(".card[data-id=\\"" + par.id + "\\"]");',
            '      const sX = par.x + cardW / 2, sY = par.y + (pEl ? pEl.offsetHeight : 78), midY = (sY + cY) / 2;',
            '      createPath("M " + sX + " " + sY + " C " + sX + " " + midY + ", " + cX + " " + midY + ", " + cX + " " + cY, "#94a3b8", false);',
            '    }',
            '  });',
            '}',
            'function updLb() { const im = document.getElementById("lightboxImg"); if (im) im.style.transform = "translate(" + lbX + "px, " + lbY + "px) scale(" + lbScale + ")"; }',
            'function openLightbox(src) { lbScale = 1; lbX = 0; lbY = 0; const im = document.getElementById("lightboxImg"); im.src = src; updLb(); document.getElementById("lightboxOverlay").classList.remove("hidden"); }',
            'function closeLightbox() { document.getElementById("lightboxOverlay").classList.add("hidden"); }',
            'function openSidebar(id) {',
            '  selectedId = id; const p = people.find(x => x.id === id); if (!p) return;',
            '  document.querySelectorAll(".card").forEach(c => c.classList.toggle("selected", Number(c.dataset.id) === id));',
            '  document.getElementById("sideTitle").textContent = p.name || "Карточка";',
            '  document.getElementById("previewPhoto").src = p.photo || DEFAULT_AVATAR;',
            '  document.getElementById("viewName").textContent = p.name || "Не указано";',
            '  document.getElementById("viewDates").textContent = getDisplayDates(p) || "Не указаны";',
            '  document.getElementById("viewBio").textContent = p.bio || "Нет описания";',
            '  const rels = new Array(), f = people.find(x => x.id === p.fid), m = people.find(x => x.id === p.mid), s = people.find(x => x.id === p.partner), kids = people.filter(x => x.fid === p.id || x.mid === p.id);',
            '  if (f) rels.push("Отец: " + f.name); if (m) rels.push("Мать: " + m.name); if (s) rels.push("Супруг(а): " + s.name); if (kids.length) rels.push("Дети: " + kids.map(k => k.name).join(", "));',
            '  document.getElementById("viewRelations").textContent = rels.length ? rels.join("\\n") : "Связи не указаны";',
            '  const gList = Array.isArray(p.gallery) ? p.gallery.filter(Boolean) : [];',
            '  const gWrap = document.getElementById("viewGalleryWrap"), gGrid = document.getElementById("viewGalleryGrid");',
            '  gGrid.innerHTML = "";',
            '  if (!gList.length) { gWrap.classList.add("hidden"); } else {',
            '    gWrap.classList.remove("hidden");',
            '    gList.forEach(src => { const cell = document.createElement("div"); cell.className = "gallery-thumb-wrap"; const im = document.createElement("img"); im.className = "gallery-thumb"; im.src = src; im.onclick = () => openLightbox(src); cell.appendChild(im); gGrid.appendChild(cell); });',
            '  }',
            '  sidebar.classList.add("open");',
            '}',
            'function closeSidebar() { selectedId = null; sidebar.classList.remove("open"); document.querySelectorAll(".card").forEach(c => c.classList.remove("selected")); }',
            'function handleSearch() {',
            '  const q = document.getElementById("searchInput").value.trim().toLowerCase(), box = document.getElementById("searchResults");',
            '  if (!q) { box.classList.add("hidden"); return; }',
            '  const list = people.filter(p => (p.name || "").toLowerCase().includes(q));',
            '  box.innerHTML = !list.length ? "<div class=\\"search-empty\\">Никого не найдено</div>" : list.map(p => "<div class=\\"search-item\\" onclick=\\"focusOnPerson(" + p.id + ")\\"><img src=\\"" + (p.photo || DEFAULT_AVATAR) + "\\"><div><div class=\\"s-name\\">" + p.name + "</div><div class=\\"s-dates\\">" + getDisplayDates(p) + "</div></div></div>").join("");',
            '  box.classList.remove("hidden");',
            '}',
            'function focusOnPerson(id) {',
            '  const p = people.find(x => x.id === id); if (!p) return;',
            '  document.getElementById("searchResults").classList.add("hidden");',
            '  const r = viewport.getBoundingClientRect(); scale = 1;',
            '  panX = Math.round(r.width / 2 - (p.x + 110)); panY = Math.round(r.height / 2 - (p.y + 40));',
            '  canvas.style.transition = "transform 0.4s ease"; updateTransform();',
            '  setTimeout(() => { canvas.style.transition = ""; }, 420); openSidebar(id);',
            '}',
            'function updateTransform() { canvas.style.transform = "translate(" + panX + "px, " + panY + "px) scale(" + scale + ")"; }',
            'function centerView(instant) {',
            '  if (!people.length) { scale = 1; panX = 100; panY = 60; updateTransform(); return; }',
            '  const r = viewport.getBoundingClientRect(); let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;',
            '  people.forEach(p => { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x + 220); maxY = Math.max(maxY, p.y + 90); });',
            '  scale = Math.min(Math.max(0.12, Math.min(r.width / (maxX - minX + 80), r.height / (maxY - minY + 80))), 1);',
            '  panX = Math.round((r.width - (maxX - minX) * scale) / 2 - minX * scale); panY = Math.round((r.height - (maxY - minY) * scale) / 2 - minY * scale);',
            '  if (!instant) { canvas.style.transition = "transform 0.4s ease"; setTimeout(() => { canvas.style.transition = ""; }, 420); }',
            '  updateTransform();',
            '}',
            'function recalcRowsVerticalLayout() {',
            '  if (!people.length) return;',
            '  const isLarge = document.body.classList.contains("large-cards");',
            '  const isHidden = document.body.classList.contains("hide-photos");',
            '  const sorted = [...people].sort((a, b) => (Number(a.y) || 0) - (Number(b.y) || 0));',
            '  const groups = new Array();',
            '  sorted.forEach(p => { const py = Number(p.y) || 0, last = groups.at(-1); if (last && Math.abs(py - last.baseY) <= 40) last.items.push(p); else groups.push({ baseY: py, items: new Array(p) }); });',
            '  let curY = groups.at(0).baseY;',
            '  groups.forEach(g => { const hasPh = isLarge && !isHidden && g.items.some(p => Boolean(p.photo && p.photo.trim())); g.items.forEach(p => { p.y = Math.round(curY); }); curY += hasPh ? 330 : 185; });',
            '  render(); centerView(true);',
            '}',
            'function readStore(k, fb) { try { const v = localStorage.getItem(k); return v !== null ? v : fb; } catch(e) { return fb; } }',
            'function writeStore(k, v) { try { localStorage.setItem(k, v); } catch(e) {} }',
            'function applyTheme(m) { const d = m === "dark" || (m === "system" && Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches)); document.body.classList.toggle("dark-theme", d); }',
            'function changeTheme(m) { writeStore("familyTreeTheme", m); applyTheme(m); }',
            'function changeCardStyle(m) { writeStore("familyTreeCardStyle", m); document.body.classList.toggle("large-cards", m === "large"); recalcRowsVerticalLayout(); }',
            'function changeShowPhotos(s) { writeStore("familyTreeShowPhotos", s ? "1" : "0"); document.body.classList.toggle("hide-photos", !s); recalcRowsVerticalLayout(); }',
            'function changeShowGenderStripe(s) { writeStore("familyTreeShowGenderStripe", s ? "1" : "0"); document.body.classList.toggle("hide-gender-stripe", !s); }',
            'function openSettings() {',
            '  const el = id => document.getElementById(id);',
            '  if (el("themeSelect")) el("themeSelect").value = readStore("familyTreeTheme", "system");',
            '  if (el("cardStyleSelect")) el("cardStyleSelect").value = readStore("familyTreeCardStyle", "compact");',
            '  if (el("showPhotosCheck")) el("showPhotosCheck").checked = readStore("familyTreeShowPhotos", "1") === "1";',
            '  if (el("showGenderStripeCheck")) el("showGenderStripeCheck").checked = readStore("familyTreeShowGenderStripe", "1") === "1";',
            '  if (el("settingsOverlay")) el("settingsOverlay").classList.remove("hidden");',
            '}',
            'function closeSettings() { const ov = document.getElementById("settingsOverlay"); if (ov) ov.classList.add("hidden"); }',
            'const lbOv = document.getElementById("lightboxOverlay"), lbIm = document.getElementById("lightboxImg");',
            'document.getElementById("lightboxClose").addEventListener("click", closeLightbox);',
            'lbOv.addEventListener("click", e => { if (e.target === lbOv && !lbMoved) closeLightbox(); lbMoved = false; });',
            'lbOv.addEventListener("wheel", e => { e.preventDefault(); lbScale = Math.min(Math.max(1, lbScale * (e.deltaY < 0 ? 1.15 : 0.87)), 5); if (lbScale === 1) { lbX = 0; lbY = 0; } updLb(); }, { passive: false });',
            'lbIm.addEventListener("mousedown", e => { if (lbScale <= 1) return; e.preventDefault(); lbDrag = true; lbMoved = false; lbSx = e.clientX - lbX; lbSy = e.clientY - lbY; lbIm.classList.add("dragging"); });',
            'window.addEventListener("mousemove", e => { if (!lbDrag) return; const nx = e.clientX - lbSx, ny = e.clientY - lbSy; if (Math.abs(nx - lbX) > 2 || Math.abs(ny - lbY) > 2) lbMoved = true; lbX = nx; lbY = ny; updLb(); });',
            'window.addEventListener("mouseup", () => { lbDrag = false; lbIm.classList.remove("dragging"); });',
            'lbOv.addEventListener("touchstart", e => { if (e.touches.length === 1 && lbScale > 1) { lbDrag = true; lbMoved = false; lbSx = e.touches[0].clientX - lbX; lbSy = e.touches[0].clientY - lbY; } else if (e.touches.length === 2) { lbDrag = false; lbPinch = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); lbPinchSc = lbScale; } }, { passive: true });',
            'lbOv.addEventListener("touchmove", e => { if (lbOv.classList.contains("hidden")) return; if (e.touches.length === 1 && lbDrag && lbScale > 1) { e.preventDefault(); lbMoved = true; lbX = e.touches[0].clientX - lbSx; lbY = e.touches[0].clientY - lbSy; updLb(); } else if (e.touches.length === 2 && lbPinch > 0) { e.preventDefault(); lbScale = Math.min(Math.max(1, lbPinchSc * (Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY) / lbPinch)), 5); if (lbScale === 1) { lbX = 0; lbY = 0; } updLb(); } }, { passive: false });',
            'lbOv.addEventListener("touchend", () => { lbDrag = false; lbPinch = 0; });',
            'document.addEventListener("keydown", e => { if (e.key === "Escape" && !lbOv.classList.contains("hidden")) closeLightbox(); });',
            'viewport.addEventListener("mousedown", e => { isPanning = true; startPanX = e.clientX - panX; startPanY = e.clientY - panY; });',
            'window.addEventListener("mousemove", e => { if (isPanning) { panX = e.clientX - startPanX; panY = e.clientY - startPanY; updateTransform(); } });',
            'window.addEventListener("mouseup", () => { isPanning = false; });',
            'viewport.addEventListener("wheel", e => { e.preventDefault(); const r = viewport.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, ns = Math.min(Math.max(0.12, scale * (e.deltaY < 0 ? 1.1 : 0.9)), 2.5); panX = mx - (mx - panX) * (ns / scale); panY = my - (my - panY) * (ns / scale); scale = ns; updateTransform(); }, { passive: false });',
            'viewport.addEventListener("touchstart", e => { if (e.touches.length === 1) { isPanning = true; startPanX = e.touches.item(0).clientX - panX; startPanY = e.touches.item(0).clientY - panY; } else if (e.touches.length === 2) { isPanning = false; initialPinchDist = Math.hypot(e.touches.item(0).clientX - e.touches.item(1).clientX, e.touches.item(0).clientY - e.touches.item(1).clientY); initialScale = scale; } }, { passive: true });',
            'viewport.addEventListener("touchmove", e => { if (e.touches.length === 1 && isPanning) { panX = e.touches.item(0).clientX - startPanX; panY = e.touches.item(0).clientY - startPanY; updateTransform(); } else if (e.touches.length === 2 && initialPinchDist > 0) { e.preventDefault(); scale = Math.min(Math.max(0.12, initialScale * (Math.hypot(e.touches.item(0).clientX - e.touches.item(1).clientX, e.touches.item(0).clientY - e.touches.item(1).clientY) / initialPinchDist)), 2.5); updateTransform(); } }, { passive: false });',
            'viewport.addEventListener("touchend", () => { isPanning = false; initialPinchDist = 0; });',
            'applyTheme(readStore("familyTreeTheme", "system"));',
            'document.body.classList.toggle("large-cards", readStore("familyTreeCardStyle", "compact") === "large");',
            'document.body.classList.toggle("hide-photos", readStore("familyTreeShowPhotos", "1") !== "1");',
            'document.body.classList.toggle("hide-gender-stripe", readStore("familyTreeShowGenderStripe", "1") !== "1");',
            'recalcRowsVerticalLayout();'
        );
        const lt = "<", gt = ">";
        const openTag = lt + "script" + gt, closeTag = lt + "/script" + gt;
        const headHtml = lt + "!DOCTYPE html" + gt + lt + "html lang=\"ru\"" + gt + lt + "head" + gt + lt + "meta charset=\"UTF-8\"" + gt + lt + "meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no\"" + gt + lt + "title" + gt + "Семейное дерево (Оффлайн)" + lt + "/title" + gt + lt + "style" + gt + cssText + lt + "/style" + gt + lt + "/head" + gt + lt + "body" + gt;
        const barHtml = lt + "div id=\"toolbar\"" + gt + lt + "div class=\"left-side\"" + gt + lt + "h1" + gt + "Семейное дерево" + lt + "/h1" + gt + lt + "span class=\"badge-mode\"" + gt + "Оффлайн-архив" + lt + "/span" + gt + lt + "/div" + gt + lt + "div class=\"search-wrap\"" + gt + lt + "input type=\"text\" id=\"searchInput\" placeholder=\"🔍 Поиск по ФИО...\" oninput=\"handleSearch()\"" + gt + lt + "div id=\"searchResults\" class=\"search-results hidden\"" + gt + lt + "/div" + gt + lt + "/div" + gt + lt + "div class=\"btn-group\"" + gt + lt + "button class=\"secondary\" onclick=\"centerView()\"" + gt + "🎯 По центру" + lt + "/button" + gt + lt + "button class=\"secondary\" onclick=\"openSettings()\" title=\"Настройки\"" + gt + "⚙️" + lt + "/button" + gt + lt + "/div" + gt + lt + "/div" + gt;
        const viewHtml = lt + "div id=\"viewport\"" + gt + lt + "div id=\"canvas\"" + gt + lt + "svg id=\"lines\"" + gt + lt + "/svg" + gt + lt + "div id=\"cards\"" + gt + lt + "/div" + gt + lt + "/div" + gt + lt + "/div" + gt;
        const sideHtml = lt + "div id=\"sidebar\"" + gt +
            lt + "div class=\"sidebar-header\"" + gt + lt + "h2 id=\"sideTitle\"" + gt + "Карточка" + lt + "/h2" + gt + lt + "button class=\"close-btn\" onclick=\"closeSidebar()\"" + gt + "×" + lt + "/button" + gt + lt + "/div" + gt +
            lt + "div class=\"profile-photo-wrap\"" + gt + lt + "img id=\"previewPhoto\" class=\"profile-photo\" src=\"\" alt=\"\"" + gt + lt + "/div" + gt +
            lt + "div id=\"viewFields\"" + gt +
            lt + "div class=\"field\"" + gt + lt + "label" + gt + "ФИО" + lt + "/label" + gt + lt + "div id=\"viewName\" class=\"field-readonly\"" + gt + lt + "/div" + gt + lt + "/div" + gt +
            lt + "div class=\"field\"" + gt + lt + "label" + gt + "Даты жизни" + lt + "/label" + gt + lt + "div id=\"viewDates\" class=\"field-readonly\"" + gt + lt + "/div" + gt + lt + "/div" + gt +
            lt + "div class=\"field\"" + gt + lt + "label" + gt + "Близкие связи" + lt + "/label" + gt + lt + "div id=\"viewRelations\" class=\"field-readonly\"" + gt + lt + "/div" + gt + lt + "/div" + gt +
            lt + "div class=\"field\"" + gt + lt + "label" + gt + "Информация / Биография" + lt + "/label" + gt + lt + "div id=\"viewBio\" class=\"field-readonly\"" + gt + lt + "/div" + gt + lt + "/div" + gt +
            lt + "div id=\"viewGalleryWrap\" class=\"field gallery-section hidden\"" + gt + lt + "label" + gt + "Галерея" + lt + "/label" + gt + lt + "div id=\"viewGalleryGrid\" class=\"gallery-grid\"" + gt + lt + "/div" + gt + lt + "/div" + gt +
            lt + "/div" + gt + lt + "/div" + gt;
        const lbHtml = lt + "div id=\"lightboxOverlay\" class=\"lightbox-overlay hidden\"" + gt +
            lt + "button type=\"button\" id=\"lightboxClose\" class=\"lightbox-close\" aria-label=\"Закрыть\"" + gt + "×" + lt + "/button" + gt +
            lt + "img id=\"lightboxImg\" class=\"lightbox-img\" src=\"\" alt=\"\" draggable=\"false\"" + gt +
            lt + "/div" + gt;
        const setHtml = lt + "div id=\"settingsOverlay\" class=\"hidden\" onclick=\"if(event.target===this) closeSettings()\"" + gt +
            lt + "div class=\"modal-box\"" + gt +
            lt + "div style=\"display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;\"" + gt + lt + "h3 style=\"margin:0;\"" + gt + "Настройки" + lt + "/h3" + gt + lt + "button class=\"close-btn\" onclick=\"closeSettings()\"" + gt + "×" + lt + "/button" + gt + lt + "/div" + gt +
            lt + "div class=\"field\"" + gt + lt + "label" + gt + "Тема оформления" + lt + "/label" + gt + lt + "select id=\"themeSelect\" onchange=\"changeTheme(this.value)\"" + gt + lt + "option value=\"system\"" + gt + "Системная" + lt + "/option" + gt + lt + "option value=\"light\"" + gt + "Светлая" + lt + "/option" + gt + lt + "option value=\"dark\"" + gt + "Тёмная" + lt + "/option" + gt + lt + "/select" + gt + lt + "/div" + gt +
            lt + "div class=\"field\"" + gt + lt + "label" + gt + "Вид карточек" + lt + "/label" + gt + lt + "select id=\"cardStyleSelect\" onchange=\"changeCardStyle(this.value)\"" + gt + lt + "option value=\"compact\"" + gt + "Компактные" + lt + "/option" + gt + lt + "option value=\"large\"" + gt + "Крупные с фото" + lt + "/option" + gt + lt + "/select" + gt + lt + "/div" + gt +
            lt + "div class=\"field\"" + gt + lt + "label style=\"display:flex;align-items:center;gap:8px;cursor:pointer;\"" + gt + lt + "input type=\"checkbox\" id=\"showPhotosCheck\" style=\"width:auto;margin:0;\" onchange=\"changeShowPhotos(this.checked)\"" + gt + " Показывать фотографии" + lt + "/label" + gt + lt + "/div" + gt +
            lt + "div class=\"field\"" + gt + lt + "label style=\"display:flex;align-items:center;gap:8px;cursor:pointer;\"" + gt + lt + "input type=\"checkbox\" id=\"showGenderStripeCheck\" style=\"width:auto;margin:0;\" onchange=\"changeShowGenderStripe(this.checked)\"" + gt + " Цветная полоса пола" + lt + "/label" + gt + lt + "/div" + gt +
            lt + "div style=\"display:flex;justify-content:flex-end;margin-top:16px;\"" + gt + lt + "button onclick=\"closeSettings()\"" + gt + "Готово" + lt + "/button" + gt + lt + "/div" + gt +
            lt + "/div" + gt + lt + "/div" + gt;

        const htmlParts = new Array(headHtml, barHtml, viewHtml, sideHtml, lbHtml, setHtml, openTag + "\n", scriptLines.join("\n"), "\n" + closeTag, lt + "/body" + gt + lt + "/html" + gt);
        const blob = new Blob(new Array(htmlParts.join("")), { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "Семейное_дерево_" + new Date().toISOString().slice(0, 10) + ".html";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        statusEl.textContent = "Оффлайн-файл скачан";
    } catch (err) {
        statusEl.textContent = "Ошибка экспорта";
    }
}

function applyTheme(mode) {
    let isDark = false;
    if (mode === "dark") isDark = true;
    else if (mode === "system") isDark = Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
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

    // Группируем карточки по текущим горизонтальным рядам (с допуском 30px)
    const sortedByY = [...people].sort((a, b) => (Number(a.y) || 0) - (Number(b.y) || 0));
    const rowGroups = new Array();
    sortedByY.forEach(p => {
        const py = Number(p.y) || 0;
        const lastGroup = rowGroups.at(-1);
        if (lastGroup && Math.abs(py - lastGroup.baseY) <= 40) {
            lastGroup.items.push(p);
        } else {
            rowGroups.push({ baseY: py, items: new Array(p) });
        }
    });

    let curY = rowGroups.at(0).baseY;
    rowGroups.forEach(g => {
        const rowHasPhotos = isLargeMode && !isPhotosHidden && g.items.some(p => Boolean(p.photo && p.photo.trim()));
        g.items.forEach(p => { p.y = Math.round(curY); });
        curY += rowHasPhotos ? 330 : 185;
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
    let savedStyle = "compact";
    try { savedStyle = localStorage.getItem("familyTreeCardStyle") || "compact"; } catch (e) {}
    applyCardStyle(savedStyle);
})();

function getVerticalStep() {
    const isLarge = document.body.classList.contains("large-cards");
    const isHidden = document.body.classList.contains("hide-photos");
    return (isLarge && !isHidden) ? 330 : 200;
}

function changeShowPhotos(show) {
    try { localStorage.setItem("familyTreeShowPhotos", show ? "1" : "0"); } catch (e) {}
    applyShowPhotos(show);
}

(function initShowPhotos() {
    let show = true;
    try {
        const raw = localStorage.getItem("familyTreeShowPhotos");
        if (raw !== null) show = raw === "1";
    } catch (e) {}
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
    try {
        const raw = localStorage.getItem("familyTreeShowGenderStripe");
        if (raw !== null) show = raw === "1";
    } catch (e) {}
    applyShowGenderStripe(show);
})();

const DEFAULT_TREE_PALETTE = [
    "#10b981", // изумрудно-зелёный
    "#a855f7", // ярко-фиолетовый
    "#eab308", // насыщенный жёлтый
    "#ef4444", // ярко-красный
    "#22d3ee", // светло-бирюзовый
    "#84cc16", // салатовый (лайм)
    "#c084fc", // светло-сиреневый
    "#f43f5e"  // кораллово-красный
];

function getTreeColorsConfig() {
    try {
        const raw = localStorage.getItem("familyTreeColors");
        if (raw) return JSON.parse(raw);
    } catch (e) {}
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
        inp.oninput = () => {
            cb.checked = true;
            setTreeColorValue(t.id, inp.value);
        };

        row.appendChild(lbl);
        row.appendChild(inp);
        box.appendChild(row);
    });
}

function toggleTreeColor(treeId, enabled) {
    const cfg = getTreeColorsConfig();
    const idx = allTrees.findIndex(t => t.id === treeId);
    const fallback = DEFAULT_TREE_PALETTE[Math.max(0, idx) % DEFAULT_TREE_PALETTE.length];
    cfg[treeId] = { enabled: enabled, color: (cfg[treeId] && cfg[treeId].color) ? cfg[treeId].color : fallback };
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
    const findInTree = (t) => t.people.find(item => {
        if (pKey) return makePersonKey(item) === pKey;
        return (item.name || "").trim().toLowerCase() === normName;
    });

    const found = findInTree(tree);
    if (!found) return false;

    const spouse = found.partner ? tree.people.find(s => s.id === found.partner) : null;

    if (found.fid || found.mid) {
        if (spouse && ((found.fid && found.fid === spouse.fid) || (found.mid && found.mid === spouse.mid))) {
            return false;
        }
        // Если родители этого человека есть и в других деревьях, оставляем только то дерево,
        // где эта ветка полнее (есть братья/сёстры или предки выше)
        const treesWithParents = allTrees.filter(t => {
            const m = findInTree(t);
            return m && (m.fid || m.mid);
        });
        if (treesWithParents.length > 1) {
            const getBranchScore = (t) => {
                const m = findInTree(t);
                const siblings = t.people.filter(c => (m.fid && c.fid === m.fid) || (m.mid && c.mid === m.mid)).length;
                const f = m.fid ? t.people.find(x => x.id === m.fid) : null;
                const mo = m.mid ? t.people.find(x => x.id === m.mid) : null;
                const grandparents = (f && (f.fid || f.mid) ? 1 : 0) + (mo && (mo.fid || mo.mid) ? 1 : 0);
                return siblings * 2 + grandparents * 3;
            };
            const maxScore = Math.max(...treesWithParents.map(getBranchScore));
            if (getBranchScore(tree) < maxScore) return false;
        }
        return true;
    }

    if (spouse && (spouse.fid || spouse.mid)) return false;

    const kids = tree.people.filter(c => c.fid === found.id || c.mid === found.id);
    if (kids.length > 0 && found.partner) {
        const otherTreesHaveParents = allTrees.some(other => {
            if (other.id === tree.id) return false;
            const inOther = findInTree(other);
            return inOther && (inOther.fid || inOther.mid);
        });
        if (otherTreesHaveParents) return false;
    }

    return true;
}

function getPersonTreeColors(p) {
    const cfg = getTreeColorsConfig();
    const matchedColors = [];

    allTrees.forEach(t => {
        const entry = cfg[t.id];
        if (!entry || !entry.enabled) return;
        if (isBloodMemberOfTree(p, t)) {
            matchedColors.push(entry.color);
        }
    });

    return matchedColors;
}

function openSettings() {
    const saved = localStorage.getItem("familyTreeTheme") || "system";
    const sel = document.getElementById("themeSelect");
    if (sel) sel.value = saved;
    const savedCardStyle = localStorage.getItem("familyTreeCardStyle") || "compact";
    const cardSel = document.getElementById("cardStyleSelect");
    if (cardSel) cardSel.value = savedCardStyle;
    const showPhotos = (localStorage.getItem("familyTreeShowPhotos") ?? "1") === "1";
    const photoCheck = document.getElementById("showPhotosCheck");
    if (photoCheck) photoCheck.checked = showPhotos;
    const showStripe = (localStorage.getItem("familyTreeShowGenderStripe") ?? "1") === "1";
    const stripeCheck = document.getElementById("showGenderStripeCheck");
    if (stripeCheck) stripeCheck.checked = showStripe;
    document.getElementById("settingsOverlay").classList.remove("hidden");
}

function closeSettings() {
    document.getElementById("settingsOverlay").classList.add("hidden");
}

(function initTheme() {
    const saved = localStorage.getItem("familyTreeTheme") || "system";
    applyTheme(saved);
    if (window.matchMedia) {
        window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
            if ((localStorage.getItem("familyTreeTheme") || "system") === "system") applyTheme("system");
        });
    }
})();
function openTreesModal() {
    renderTreesList();
    const addBox = document.getElementById('addTreeBox');
    if (addBox) addBox.classList.toggle('hidden', !isEditMode);
    document.getElementById('treesOverlay').classList.remove('hidden');
}

function closeTreesModal() {
    document.getElementById('treesOverlay').classList.add('hidden');
}

function renderTreesList() {
    const box = document.getElementById('treesList');
    box.innerHTML = '';
    allTrees.forEach(t => {
        const checked = activeTreeIds.includes(t.id) ? 'checked' : '';
        const delBtn = (isEditMode && allTrees.length > 1)
            ? '<button class="danger" style="padding:4px 8px;font-size:12px;" onclick="deleteTree(\'' + t.id + '\')">✕</button>'
            : '';
        const row = document.createElement('div');
        row.className = 'tree-item';
        row.innerHTML = '<label><input type="checkbox" ' + checked + ' onchange="toggleTreeSelection(\'' + t.id + '\', this.checked)"> ' + t.name + ' <span style="color:#64748b;font-size:12px;">(' + t.people.length + ')</span></label>' + delBtn;
        box.appendChild(row);
    });
}

function toggleTreeSelection(id, isChecked) {
    if (isChecked) {
        if (!activeTreeIds.includes(id)) activeTreeIds.push(id);
    } else {
        if (activeTreeIds.length <= 1) { renderTreesList(); return; }
        activeTreeIds = activeTreeIds.filter(x => x !== id);
    }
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
    const raw = (p.birthDate || p.dates || "").trim();
    const match = raw.match(/\b(1[789]\d{2}|20\d{2})\b/);
    return match ? match.at(0) : "";
}

function makePersonKey(p) {
    const normName = (p.name || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
    if (!normName) return "";
    const year = extractBirthYear(p);
    return year ? (normName + "|" + year) : normName;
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

                // Ищем этого же человека в других деревьях, чтобы подтянуть его супруга
                for (const otherTree of allTrees) {
                    if (otherTree.id === single.id) continue;
                    const matchInOther = otherTree.people.find(item => {
                        if (pKey) return makePersonKey(item) === pKey;
                        return (item.name || "").trim().toLowerCase() === normName;
                    });
                    if (matchInOther && matchInOther.partner) {
                        const extSpouse = otherTree.people.find(s => s.id === matchInOther.partner);
                        if (extSpouse) {
                            const spouseKey = makePersonKey(extSpouse);
                            const alreadyShown = viewList.some(v =>
                                (spouseKey && makePersonKey(v) === spouseKey) ||
                                (v.name || "").trim().toLowerCase() === (extSpouse.name || "").trim().toLowerCase()
                            );
                            if (!alreadyShown) {
                                const guestId = tempId--;
                                const localP = viewList.find(v => v.id === p.id);
                                if (localP) localP.partner = guestId;
                                viewList.push({
                                    ...extSpouse,
                                    id: guestId,
                                    fid: null,
                                    mid: null,
                                    partner: p.id,
                                    x: p.x + 255,
                                    y: p.y
                                });
                            }
                            break;
                        }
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
    if (isEditMode) {
        isEditMode = false;
        updateModeUI();
    }

    const mergedList = new Array();
    const keyToMerged = new Map();
    const oldIdToMergedId = new Map();
    let nextId = 1;

    selectedTrees.forEach((tree, tIdx) => {
        tree.people.forEach(p => {
            const uid = tree.id + "_" + p.id;
            const key = makePersonKey(p);
            if (key && keyToMerged.has(key)) {
                const existing = keyToMerged.get(key);
                oldIdToMergedId.set(uid, existing.id);
                if (!existing.photo && p.photo) existing.photo = p.photo;
                if (!existing.birthDate && p.birthDate) existing.birthDate = p.birthDate;
                if (!existing.deathDate && p.deathDate) existing.deathDate = p.deathDate;
                if (p.isAlive) existing.isAlive = true;
                if ((!existing.gallery || !existing.gallery.length) && Array.isArray(p.gallery) && p.gallery.length) {
                    existing.gallery = [...p.gallery];
                }
                if (p.bio && (!existing.bio || !existing.bio.includes(p.bio))) {
                    existing.bio = existing.bio ? (existing.bio + "\n\n[" + tree.name + "]: " + p.bio) : p.bio;
                }
            } else {
                const copy = {
                    id: nextId++,
                    name: p.name, gender: p.gender,
                    birthDate: p.birthDate, deathDate: p.deathDate, isAlive: p.isAlive, dates: p.dates,
                    bio: p.bio || "", photo: p.photo || "",
                    gallery: Array.isArray(p.gallery) ? [...p.gallery] : [],
                    fid: null, mid: null, partner: null,
                    x: p.x + tIdx * 650, y: p.y
                };
                mergedList.push(copy);
                oldIdToMergedId.set(uid, copy.id);
                if (key) keyToMerged.set(key, copy);
            }
        });
    });

    selectedTrees.forEach(tree => {
        tree.people.forEach(p => {
            const mId = oldIdToMergedId.get(tree.id + "_" + p.id);
            const mPerson = mergedList.find(x => x.id === mId);
            if (!mPerson) return;
            if (p.fid && !mPerson.fid) mPerson.fid = oldIdToMergedId.get(tree.id + "_" + p.fid) || null;
            if (p.mid && !mPerson.mid) mPerson.mid = oldIdToMergedId.get(tree.id + "_" + p.mid) || null;
            if (p.partner && !mPerson.partner) mPerson.partner = oldIdToMergedId.get(tree.id + "_" + p.partner) || null;
        });
    });

    people = normalizePeopleData(mergedList);
    closeSidebar();
    autoLayout(true);
}

function highlightConnections(personId) {
    const p = people.find(x => x.id === personId);
    if (!p) return;

    const relatedSet = new Set();
    relatedSet.add(p.id);
    if (p.fid) relatedSet.add(p.fid);
    if (p.mid) relatedSet.add(p.mid);
    if (p.partner) relatedSet.add(p.partner);
    people.forEach(child => {
        if (child.fid === p.id || child.mid === p.id) relatedSet.add(child.id);
    });

    canvas.classList.add('has-hover');
    cardsContainer.querySelectorAll('.card').forEach(card => {
        const cid = Number(card.dataset.id);
        card.classList.toggle('highlighted', relatedSet.has(cid));
    });
    linesSvg.querySelectorAll('path').forEach(path => {
        const relAttr = path.dataset.related || "";
        const ids = relAttr.split(",").map(Number);
        const isDirect = ids.includes(p.id);
        const isParentsSpouseLine = Boolean(p.fid && p.mid && ids.length === 2 && ids.includes(p.fid) && ids.includes(p.mid));
        path.classList.toggle('highlighted', isDirect || isParentsSpouseLine);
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
        const isCurrentTree = activeTreeIds.length === 1 && activeTreeIds.at(0) === t.id;
        const existsInTree = isCurrentTree || t.people.some(item => {
            if (pKey) return makePersonKey(item) === pKey;
            return (item.name || "").trim().toLowerCase() === (person.name || "").trim().toLowerCase();
        });

        const lbl = document.createElement('label');
        lbl.style.cssText = 'display:flex; align-items:center; gap:8px; margin:0; font-weight:400; cursor:pointer; font-size:13px;';
        lbl.innerHTML = '<input type="checkbox" value="' + t.id + '" ' + (existsInTree ? 'checked' : '') + ' style="width:auto; margin:0;"> ' + t.name;
        box.appendChild(lbl);
    });
}

function syncPersonAcrossTrees(person) {
    const box = document.getElementById('inpPersonTrees');
    if (!box) return;
    const checkedIds = Array.from(box.querySelectorAll('input[type="checkbox"]:checked')).map(cb => cb.value);
    const pKey = makePersonKey(person);
    const normName = (person.name || "").trim().toLowerCase();

    allTrees.forEach(t => {
        const isCurrentTree = activeTreeIds.length === 1 && activeTreeIds.at(0) === t.id;
        const matchIdx = t.people.findIndex(item => {
            if (isCurrentTree) return item.id === person.id;
            if (pKey) return makePersonKey(item) === pKey;
            return (item.name || "").trim().toLowerCase() === normName;
        });

        if (checkedIds.includes(t.id)) {
            if (matchIdx === -1) {
                t.people.push({
                    id: Date.now() + Math.floor(Math.random() * 1000),
                    name: person.name, gender: person.gender,
                    birthDate: person.birthDate, deathDate: person.deathDate,
                    isAlive: person.isAlive, dates: person.dates,
                    bio: person.bio, photo: person.photo,
                    gallery: Array.isArray(person.gallery) ? [...person.gallery] : [],
                    fid: null, mid: null, partner: null,
                    x: person.x, y: person.y
                });
            } else if (!isCurrentTree) {
                const target = t.people.at(matchIdx);
                target.name = person.name;
                target.gender = person.gender;
                target.birthDate = person.birthDate;
                target.deathDate = person.deathDate;
                target.isAlive = person.isAlive;
                target.dates = person.dates;
                target.bio = person.bio;
                if (person.photo) target.photo = person.photo;
                if (Array.isArray(person.gallery)) target.gallery = [...person.gallery];
            }
        } else if (!isCurrentTree && matchIdx !== -1) {
            const removedId = t.people.at(matchIdx).id;
            t.people.forEach(m => {
                if (m.fid === removedId) m.fid = null;
                if (m.mid === removedId) m.mid = null;
                if (m.partner === removedId) m.partner = null;
            });
            t.people.splice(matchIdx, 1);
        }
    });
}

['inpFather', 'inpMother', 'inpPartner', 'inpGender'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
        el.addEventListener('change', () => {
            if (isEditMode && selectedId) {
                savePerson();
            }
        });
    }
});

let tempGalleryData = [];
let lbScale = 1, lbX = 0, lbY = 0;
let lbDragging = false, lbMoved = false, lbStartX = 0, lbStartY = 0;
let lbPinchDist = 0, lbPinchScale = 1;

function ensureGalleryUI() {
    const editBox = document.getElementById('editFields');
    if (editBox && !document.getElementById('editGalleryWrap')) {
        const wrap = document.createElement('div');
        wrap.id = 'editGalleryWrap';
        wrap.className = 'field gallery-section';
        wrap.innerHTML = '<label>Галерея</label>' +
            '<input type="file" id="inpGalleryUpload" accept="image/*" multiple>' +
            '<div id="editGalleryGrid" class="gallery-grid"></div>';
        const bioField = document.getElementById('inpBio')?.closest('.field');
        if (bioField && bioField.parentNode) {
            bioField.insertAdjacentElement('afterend', wrap);
        } else {
            editBox.appendChild(wrap);
        }
        document.getElementById('inpGalleryUpload').addEventListener('change', handleGalleryUpload);
    }
    const viewBox = document.getElementById('viewFields');
    if (viewBox && !document.getElementById('viewGalleryWrap')) {
        const wrap = document.createElement('div');
        wrap.id = 'viewGalleryWrap';
        wrap.className = 'field gallery-section hidden';
        wrap.innerHTML = '<label>Галерея</label><div id="viewGalleryGrid" class="gallery-grid"></div>';
        viewBox.appendChild(wrap);
    }
    if (!document.getElementById('lightboxOverlay')) {
        const ov = document.createElement('div');
        ov.id = 'lightboxOverlay';
        ov.className = 'lightbox-overlay hidden';
        ov.innerHTML = '<button type="button" id="lightboxClose" class="lightbox-close" aria-label="Закрыть">×</button>' +
            '<img id="lightboxImg" class="lightbox-img" src="" alt="" draggable="false">';
        document.body.appendChild(ov);
        bindLightboxEvents();
    }
}

function renderGalleryUI(person) {
    ensureGalleryUI();
    const list = Array.isArray(person.gallery) ? person.gallery.filter(Boolean) : [];
    const viewWrap = document.getElementById('viewGalleryWrap');
    const viewGrid = document.getElementById('viewGalleryGrid');
    if (viewWrap && viewGrid) {
        viewGrid.innerHTML = '';
        if (list.length === 0) {
            viewWrap.classList.add('hidden');
        } else {
            viewWrap.classList.remove('hidden');
            list.forEach(src => {
                const cell = document.createElement('div');
                cell.className = 'gallery-thumb-wrap';
                const img = document.createElement('img');
                img.className = 'gallery-thumb';
                const displaySrc = resolveImgSrc(src);
                img.src = displaySrc;
                img.onerror = () => {
                    if (localImageCache.has(src) && img.src !== localImageCache.get(src)) {
                        img.src = localImageCache.get(src);
                    }
                };
                img.onclick = () => openLightbox(displaySrc);
                cell.appendChild(img);
                viewGrid.appendChild(cell);
            });
        }
    }
    const editGrid = document.getElementById('editGalleryGrid');
    if (editGrid) {
        editGrid.innerHTML = '';
        tempGalleryData.forEach((src, idx) => {
            const cell = document.createElement('div');
            cell.className = 'gallery-thumb-wrap';
            const img = document.createElement('img');
            img.className = 'gallery-thumb';
            const displaySrc = resolveImgSrc(src);
            img.src = displaySrc;
            img.onerror = () => {
                if (localImageCache.has(src) && img.src !== localImageCache.get(src)) {
                    img.src = localImageCache.get(src);
                }
            };
            img.onclick = () => openLightbox(displaySrc);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'gallery-del-btn';
            del.textContent = '×';
            del.onclick = async (e) => {
                e.stopPropagation();
                const [removed] = tempGalleryData.splice(idx, 1);
                localImageCache.delete(removed);
                renderGalleryUI({ gallery: tempGalleryData });
                await deleteGalleryImageFromGitHub(removed);
                if (isEditMode && selectedId) await savePerson();
            };
            cell.appendChild(img);
            cell.appendChild(del);
            editGrid.appendChild(cell);
        });
    }
}

const localImageCache = new Map();

function resolveImgSrc(src) {
    if (!src) return "";
    return localImageCache.get(src) || src;
}

async function uploadGalleryImageToGitHub(dataUrl, fileName) {
    const base64Body = dataUrl.split(",")[1] || "";
    const filePath = "gallery/" + fileName;
    const url = "https://api." + "github.com" + "/repos/" + GITHUB_OWNER + "/" + GITHUB_REPO + "/contents/" + filePath;
    const res = await fetch(url, {
        method: "PUT",
        headers: {
            "Authorization": "Bearer " + GITHUB_TOKEN,
            "Accept": "application/vnd.github+json",
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            message: "Добавлено фото в галерею: " + fileName,
            content: base64Body
        })
    });
    if (!res.ok) throw new Error("Upload " + res.status);
    localImageCache.set(filePath, dataUrl);
    return filePath;
}

async function deleteGalleryImageFromGitHub(filePath) {
    if (!filePath || !filePath.startsWith("gallery/")) return;
    const url = "https://api." + "github.com" + "/repos/" + GITHUB_OWNER + "/" + GITHUB_REPO + "/contents/" + filePath;
    try {
        const infoRes = await fetch(url + "?t=" + Date.now(), {
            headers: {
                "Authorization": "Bearer " + GITHUB_TOKEN,
                "Accept": "application/vnd.github+json"
            }
        });
        if (!infoRes.ok) return;
        const info = await infoRes.json();
        if (!info.sha) return;
        await fetch(url, {
            method: "DELETE",
            headers: {
                "Authorization": "Bearer " + GITHUB_TOKEN,
                "Accept": "application/vnd.github+json",
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                message: "Удалено фото из галереи: " + filePath,
                sha: info.sha
            })
        });
    } catch (e) {}
}

function compressImageToDataUrl(file, maxSide, quality) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = ev => {
            const img = new Image();
            img.onerror = reject;
            img.onload = () => {
                const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
                const c = document.createElement("canvas");
                c.width = Math.round(img.width * ratio);
                c.height = Math.round(img.height * ratio);
                c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL("image/jpeg", quality));
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    });
}

async function handleGalleryUpload(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    statusEl.textContent = "Загрузка фото...";
    let uploaded = 0;
    for (let i = 0; i < files.length; i++) {
        try {
            const dataUrl = await compressImageToDataUrl(files[i], 1200, 0.82);
            const fileName = (selectedId || "p") + "_" + Date.now() + "_" + i + ".jpg";
            const savedPath = await uploadGalleryImageToGitHub(dataUrl, fileName);
            tempGalleryData.push(savedPath);
            uploaded++;
        } catch (err) {
            console.error(err);
            statusEl.textContent = "Ошибка загрузки фото (" + (err.message || "сети") + ")";
            return;
        }
    }
    if (uploaded > 0) {
        renderGalleryUI({ gallery: tempGalleryData });
        if (isEditMode && selectedId) savePerson();
    }
}

function updateLightboxTransform() {
    const img = document.getElementById('lightboxImg');
    if (img) img.style.transform = 'translate(' + lbX + 'px, ' + lbY + 'px) scale(' + lbScale + ')';
}

function openLightbox(src) {
    ensureGalleryUI();
    const ov = document.getElementById('lightboxOverlay');
    const img = document.getElementById('lightboxImg');
    if (!ov || !img) return;
    lbScale = 1; lbX = 0; lbY = 0;
    img.src = src;
    updateLightboxTransform();
    ov.classList.remove('hidden');
}

function closeLightbox() {
    const ov = document.getElementById('lightboxOverlay');
    if (ov) ov.classList.add('hidden');
}

function bindLightboxEvents() {
    const ov = document.getElementById('lightboxOverlay');
    const img = document.getElementById('lightboxImg');
    document.getElementById('lightboxClose').addEventListener('click', closeLightbox);
    ov.addEventListener('click', e => {
        if (e.target === ov && !lbMoved) closeLightbox();
        lbMoved = false;
    });
    ov.addEventListener('wheel', e => {
        e.preventDefault();
        const next = Math.min(Math.max(1, lbScale * (e.deltaY < 0 ? 1.15 : 0.87)), 5);
        lbScale = next;
        if (lbScale === 1) { lbX = 0; lbY = 0; }
        updateLightboxTransform();
    }, { passive: false });
    img.addEventListener('mousedown', e => {
        if (lbScale <= 1) return;
        e.preventDefault();
        lbDragging = true; lbMoved = false;
        lbStartX = e.clientX - lbX; lbStartY = e.clientY - lbY;
        img.classList.add('dragging');
    });
    window.addEventListener('mousemove', e => {
        if (!lbDragging) return;
        const nx = e.clientX - lbStartX, ny = e.clientY - lbStartY;
        if (Math.abs(nx - lbX) > 2 || Math.abs(ny - lbY) > 2) lbMoved = true;
        lbX = nx; lbY = ny;
        updateLightboxTransform();
    });
    window.addEventListener('mouseup', () => {
        lbDragging = false;
        img.classList.remove('dragging');
    });
    ov.addEventListener('touchstart', e => {
        if (e.touches.length === 1 && lbScale > 1) {
            lbDragging = true; lbMoved = false;
            lbStartX = e.touches[0].clientX - lbX;
            lbStartY = e.touches[0].clientY - lbY;
        } else if (e.touches.length === 2) {
            lbDragging = false;
            lbPinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
            lbPinchScale = lbScale;
        }
    }, { passive: true });
    ov.addEventListener('touchmove', e => {
        if (ov.classList.contains('hidden')) return;
        if (e.touches.length === 1 && lbDragging && lbScale > 1) {
            e.preventDefault();
            lbMoved = true;
            lbX = e.touches[0].clientX - lbStartX;
            lbY = e.touches[0].clientY - lbStartY;
            updateLightboxTransform();
        } else if (e.touches.length === 2 && lbPinchDist > 0) {
            e.preventDefault();
            const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
            lbScale = Math.min(Math.max(1, lbPinchScale * (d / lbPinchDist)), 5);
            if (lbScale === 1) { lbX = 0; lbY = 0; }
            updateLightboxTransform();
        }
    }, { passive: false });
    ov.addEventListener('touchend', () => { lbDragging = false; lbPinchDist = 0; });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !ov.classList.contains('hidden')) closeLightbox();
    });
}

updateModeUI();
updateTransform();
loadData();
