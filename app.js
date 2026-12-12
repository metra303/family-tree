const GITHUB_OWNER = "metra303";
const GITHUB_REPO = "family-tree";
const DATA_PATH = "data.json";
const TOKEN_BASE64 = "NEJObWdGcjVKSDZPNVNDQTlOTllramdKUFB2NUV2ZnVzZEtvdkgwQ0p1QlpDWldLTzlhS0pDNFRwOW5fbVBGRXpPUmYwWTVJMFFWT0hESkIxMV90YXBfYnVodGln";
const GITHUB_TOKEN = atob(TOKEN_BASE64).split("").reverse().join("");
const ADMIN_PASSWORD = "123";

const SVG_NS = "http://www." + "w3.org" + "/2000/svg";
const GH_API = "https://api." + "github.com" + "/repos/" + GITHUB_OWNER + "/" + GITHUB_REPO + "/contents/" + DATA_PATH;
const DEFAULT_AVATAR = "data:image/svg+xml;utf8,<svg xmlns='" + SVG_NS + "' viewBox='0 0 100 100'><rect width='100' height='100' fill='%23cbd5e1'/><circle cx='50' cy='38' r='18' fill='%23ffffff'/><path d='M20 88 C20 65, 80 65, 80 88' fill='%23ffffff'/></svg>";
const GH_API_URL = "https://github.com";

let people = new Array();
let allTrees = new Array();
let activeTreeIds = new Array();
let currentFileSha = null;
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
        const res = await fetch("data.json?t=" + Date.now());
        if (!res.ok) throw new Error("HTTP " + res.status);
        const parsed = await res.json();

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
        statusEl.textContent = "Ошибка сети";
        allTrees = new Array({ id: "tree_main", name: "Основная родословная", people: normalizePeopleData(defaultData) });
        activeTreeIds = new Array("tree_main");
        applyActiveTrees();
    }
}

async function saveData() {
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
    const levels = new Map();

    function getLevel(p, visited) {
        if (levels.has(p.id)) return levels.get(p.id);
        if (visited.has(p.id)) return 0;
        visited.add(p.id);
        let lvl = 0;
        const f = people.find(x => x.id === p.fid);
        const m = people.find(x => x.id === p.mid);
        if (f) lvl = Math.max(lvl, getLevel(f, visited) + 1);
        if (m) lvl = Math.max(lvl, getLevel(m, visited) + 1);
        levels.set(p.id, lvl);
        return lvl;
    }

    people.forEach(p => getLevel(p, new Set()));

    for (let pass = 0; pass < 4; pass++) {
        people.forEach(p => {
            if (p.partner) {
                const s = people.find(x => x.id === p.partner);
                if (s) {
                    const maxL = Math.max(levels.get(p.id) || 0, levels.get(s.id) || 0);
                    levels.set(p.id, maxL);
                    levels.set(s.id, maxL);
                }
            }
        });
    }

    const rows = new Map();
    people.forEach(p => {
        const l = levels.get(p.id) || 0;
        if (!rows.has(l)) rows.set(l, new Array());
        rows.get(l).push(p);
    });

    const centerX = 1200, startY = 100, cardW = 220, gapX = 50, spouseGap = 35, gapY = 200;
    const sortedLevels = Array.from(rows.keys()).sort((a, b) => a - b);

    sortedLevels.forEach(lvl => {
        const row = rows.get(lvl);
        const placed = new Set();
        const blocks = new Array();

        row.forEach(p => {
            if (placed.has(p.id)) return;
            placed.add(p.id);
            const spouse = p.partner ? row.find(s => s.id === p.partner && !placed.has(s.id)) : null;
            const members = new Array();
            if (spouse) {
                placed.add(spouse.id);
                const first = p.gender === 'female' ? spouse : p;
                const second = first === p ? spouse : p;
                members.push(first, second);
            } else {
                members.push(p);
            }
            let sumX = 0, cnt = 0;
            members.forEach(m => {
                const f = people.find(x => x.id === m.fid);
                const mo = people.find(x => x.id === m.mid);
                if (f) { sumX += f.x + cardW / 2; cnt++; }
                if (mo) { sumX += mo.x + cardW / 2; cnt++; }
            });
            blocks.push({
                members: members,
                width: members.length === 2 ? (cardW * 2 + spouseGap) : cardW,
                desiredX: cnt > 0 ? (sumX / cnt) : centerX
            });
        });

        blocks.sort((a, b) => a.desiredX - b.desiredX);
        const totalW = blocks.reduce((s, b) => s + b.width, 0) + Math.max(0, blocks.length - 1) * gapX;
        let curX = Math.round(centerX - totalW / 2);
        blocks.forEach(b => {
            b.members.forEach((m, idx) => {
                m.x = curX + idx * (cardW + spouseGap);
                m.y = startY + lvl * gapY;
            });
            curX += b.width + gapX;
        });
    });

    function shiftAncestors(person, dx, seen) {
        if (!person || seen.has(person.id)) return;
        seen.add(person.id);
        person.x += dx;
        if (person.fid) shiftAncestors(people.find(x => x.id === person.fid), dx, seen);
        if (person.mid) shiftAncestors(people.find(x => x.id === person.mid), dx, seen);
    }

    for (let iter = 0; iter < 3; iter++) {
        sortedLevels.forEach(lvl => {
            const row = rows.get(lvl);
            row.forEach(p => {
                const f = people.find(x => x.id === p.fid);
                const m = people.find(x => x.id === p.mid);
                if (f && m) p.x = Math.round(((f.x + cardW / 2) + (m.x + cardW / 2)) / 2 - cardW / 2);
                else if (f || m) p.x = (f || m).x;
            });
            row.forEach(p => {
                if (!p.fid && !p.mid && p.partner) {
                    const s = row.find(x => x.id === p.partner);
                    if (s && (s.fid || s.mid)) {
                        p.x = p.gender === 'female' ? (s.x + cardW + spouseGap) : (s.x - cardW - spouseGap);
                    }
                }
            });
            row.sort((a, b) => a.x - b.x);
            for (let i = 1; i < row.length; i++) {
                const prev = row.at(i - 1), curr = row.at(i);
                const minGap = prev.partner === curr.id ? spouseGap : gapX;
                if (curr.x < prev.x + cardW + minGap) curr.x = prev.x + cardW + minGap;
            }
        });

        for (let i = sortedLevels.length - 2; i >= 0; i--) {
            const row = rows.get(sortedLevels.at(i));
            const placed = new Set(), blocks = new Array();

            row.forEach(p => {
                if (placed.has(p.id)) return;
                placed.add(p.id);
                const spouse = p.partner ? row.find(s => s.id === p.partner && !placed.has(s.id)) : null;
                const members = spouse
                    ? (placed.add(spouse.id), new Array(p.x <= spouse.x ? p : spouse, p.x <= spouse.x ? spouse : p))
                    : new Array(p);
                const ids = members.map(m => m.id);
                const kids = people.filter(c => ids.includes(c.fid) || ids.includes(c.mid));
                const curLeft = members.at(0).x;
                const curRight = members.at(-1).x + cardW;
                const curWidth = curRight - curLeft;
                let targetCenter = (curLeft + curRight) / 2;
                if (kids.length > 0) {
                    targetCenter = (Math.min(...kids.map(k => k.x)) + Math.max(...kids.map(k => k.x + cardW))) / 2;
                }
                blocks.push({ members: members, width: curWidth, curLeft: curLeft, targetCenter: targetCenter });
            });

            blocks.sort((a, b) => a.targetCenter - b.targetCenter);
            let minAllowedX = -Infinity;
            blocks.forEach(b => {
                let leftX = Math.round(b.targetCenter - b.width / 2);
                if (leftX < minAllowedX) leftX = minAllowedX;
                const dx = leftX - b.curLeft;
                if (dx !== 0) {
                    b.members.forEach(m => {
                        m.x += dx;
                        const seen = new Set(new Array(m.id));
                        if (m.fid) shiftAncestors(people.find(x => x.id === m.fid), dx, seen);
                        if (m.mid) shiftAncestors(people.find(x => x.id === m.mid), dx, seen);
                    });
                }
                minAllowedX = leftX + b.width + gapX;
            });
        }
    }

    people.forEach(p => {
        p.x = Math.round(Number(p.x) || 0);
        p.y = Math.round(Number(p.y) || 0);
        const el = cardsContainer.querySelector('.card[data-id="' + p.id + '"]');
        if (el) {
            el.style.transition = 'none';
            el.style.left = p.x + 'px';
            el.style.top = p.y + 'px';
        }
    });

    drawLines();
    centerView();
    if (!skipSave) saveData();
}
function render() {
    cardsContainer.innerHTML = '';
    people.forEach(p => {
        const el = document.createElement('div');
        el.className = 'card' + (p.gender === 'female' ? ' female' : '') + (p.id === selectedId ? ' selected' : '');
        el.style.left = Math.round(p.x) + 'px';
        el.style.top = Math.round(p.y) + 'px';
        el.dataset.id = p.id;
        el.innerHTML = '<img class="card-avatar" src="' + (p.photo || DEFAULT_AVATAR) + '" alt=""><div class="card-info"><div class="card-name">' + (p.name || 'Без имени') + '</div><div class="card-dates">' + getDisplayDates(p) + '</div></div>';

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

function fillSelect(selectId, currentVal, excludeId) {
    const sel = document.getElementById(selectId);
    sel.innerHTML = '<option value="">— Не указано —</option>';
    people.forEach(item => {
        if (item.id === excludeId) return;
        const opt = document.createElement('option');
        opt.value = item.id;
        opt.textContent = item.name || 'Без имени';
        if (item.id === currentVal) opt.selected = true;
        sel.appendChild(opt);
    });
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
    const newPartnerId = Number(document.getElementById('inpPartner').value) || null;
    p.name = document.getElementById('inpName').value.trim() || 'Без имени';
    p.birthDate = document.getElementById('inpBirth').value.trim();
    p.deathDate = document.getElementById('inpDeath').value.trim();
    p.isAlive = document.getElementById('inpIsAlive').checked;
    p.dates = getDisplayDates(p);
    p.gender = document.getElementById('inpGender').value;
    p.fid = Number(document.getElementById('inpFather').value) || null;
    p.mid = Number(document.getElementById('inpMother').value) || null;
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
    render();
    openSidebar(newChild.id);
    saveData();
}

function deletePerson() {
    if (!selectedId || !confirm('Удалить этого человека из дерева?')) return;
    people.forEach(p => {
        if (p.fid === selectedId) p.fid = null;
        if (p.mid === selectedId) p.mid = null;
        if (p.partner === selectedId) p.partner = null;
    });
    people = people.filter(p => p.id !== selectedId);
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
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
    const newScale = Math.min(Math.max(0.25, scale * zoomFactor), 2.5);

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
            const newScale = Math.min(Math.max(0.25, initialScale * (currentDist / initialPinchDist)), 2.5);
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
