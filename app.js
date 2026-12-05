const BIN_ID = "6b13f6039ae09061bb996dd8";
const API_KEY = "$2a$10$2QB6teGNogfnM2SdUCThFuzcVdopez3svnihVL1my4xBKxpfyMS4y";
const ADMIN_PASSWORD = "123";

const SVG_NS = "http://www.w3.org/2000/svg";
const API_BASE = "https://api.jsonbin.io/v3/b/";
const DEFAULT_AVATAR = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' fill='%23cbd5e1'/><circle cx='50' cy='38' r='18' fill='%23ffffff'/><path d='M20 88 C20 65, 80 65, 80 88' fill='%23ffffff'/></svg>";

let people = [];
let selectedId = null;
let isEditMode = false;
let tempPhotoData = "";

let scale = 1, panX = 100, panY = 60;
let isPanning = false, startPanX = 0, startPanY = 0;
let draggedCard = null, dragOffsetX = 0, dragOffsetY = 0;

const viewport = document.getElementById('viewport');
const canvas = document.getElementById('canvas');
const cardsContainer = document.getElementById('cards');
const linesSvg = document.getElementById('lines');
const sidebar = document.getElementById('sidebar');
const statusEl = document.getElementById('syncStatus');
const searchInput = document.getElementById('searchInput');
const searchResults = document.getElementById('searchResults');

const defaultData = [
    { id: 1, name: "Иванов Иван Петрович", gender: "male", birthDate: "1950-05-12", deathDate: "2020-11-03", bio: "Основатель ветки.", fid: null, mid: null, partner: 2, photo: "", x: 180, y: 80 },
    { id: 2, name: "Иванова Мария Сергеевна", gender: "female", birthDate: "1953-08-24", deathDate: "", bio: "Учительница.", fid: null, mid: null, partner: 1, photo: "", x: 480, y: 80 },
    { id: 3, name: "Иванов Алексей Иванович", gender: "male", birthDate: "1980-02-15", deathDate: "", bio: "Старший сын.", fid: 1, mid: 2, partner: null, photo: "", x: 330, y: 270 }
];

function formatDateRu(isoStr) {
    if (!isoStr) return "";
    const parts = isoStr.split("-");
    if (parts.length !== 3) return isoStr;
    return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function getDisplayDates(p) {
    if (p.birthDate || p.deathDate) {
        const b = formatDateRu(p.birthDate) || "?";
        const d = p.deathDate ? formatDateRu(p.deathDate) : "н.в.";
        return `${b} — ${d}`;
    }
    return p.dates || "";
}

function normalizePeopleData(list) {
    list.forEach((p, idx) => {
        if (typeof p.x !== 'number') p.x = 180 + (idx % 3) * 280;
        if (typeof p.y !== 'number') p.y = 80 + Math.floor(idx / 3) * 190;
        if (!p.partner && Array.isArray(p.pids) && p.pids.length > 0) p.partner = p.pids[0];
    });
    list.forEach(p => {
        if (p.partner) {
            const spouse = list.find(s => s.id === p.partner);
            if (spouse && !spouse.partner) spouse.partner = p.id;
        }
    });
    return list;
}

// Поиск по ФИО
searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) {
        searchResults.classList.add('hidden');
        return;
    }
    const matches = people.filter(p => (p.name || '').toLowerCase().includes(q));
    if (matches.length === 0) {
        searchResults.innerHTML = '<div class="search-item"><div class="search-item-dates">Никого не найдено</div></div>';
    } else {
        searchResults.innerHTML = matches.map(p => `
            <div class="search-item" onclick="focusOnPerson(${p.id})">
                <img src="${p.photo || DEFAULT_AVATAR}" alt="">
                <div>
                    <div class="search-item-name">${p.name || 'Без имени'}</div>
                    <div class="search-item-dates">${getDisplayDates(p)}</div>
                </div>
            </div>
        `).join('');
    }
    searchResults.classList.remove('hidden');
});

searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        const q = searchInput.value.trim().toLowerCase();
        if (!q) return;
        const matches = people.filter(p => (p.name || '').toLowerCase().includes(q));
        if (matches.length > 0) focusOnPerson(matches[0].id);
    }
});

document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) searchResults.classList.add('hidden');
});

function focusOnPerson(id) {
    const p = people.find(item => item.id === id);
    if (!p) return;
    searchResults.classList.add('hidden');
    searchInput.value = p.name || '';

    const cardEl = cardsContainer.querySelector(`.card[data-id="${p.id}"]`);
    const cardW = 220;
    const cardH = cardEl ? cardEl.offsetHeight : 78;
    const sidebarOffset = 175;
    const viewW = viewport.clientWidth - sidebarOffset;
    const viewH = viewport.clientHeight;

    scale = 1.05;
    panX = (viewW / 2) - (p.x + cardW / 2) * scale;
    panY = (viewH / 2) - (p.y + cardH / 2) * scale;

    canvas.classList.add('smooth-pan');
    updateTransform();
    setTimeout(() => canvas.classList.remove('smooth-pan'), 500);
    openSidebar(p.id);
}

// Автоматическая ровная расстановка по поколениям
function autoLayout() {
    if (people.length === 0) return;

    // 1. Вычисляем поколение (уровень сверху вниз) для каждого человека
    const levelMap = new Map();
    people.forEach(p => levelMap.set(p.id, 0));

    let changed = true;
    let guard = 0;
    while (changed && guard < 50) {
        changed = false;
        guard++;
        people.forEach(p => {
            let maxParentLvl = -1;
            if (p.fid && levelMap.has(p.fid)) maxParentLvl = Math.max(maxParentLvl, levelMap.get(p.fid));
            if (p.mid && levelMap.has(p.mid)) maxParentLvl = Math.max(maxParentLvl, levelMap.get(p.mid));
            if (maxParentLvl >= 0 && levelMap.get(p.id) <= maxParentLvl) {
                levelMap.set(p.id, maxParentLvl + 1);
                changed = true;
            }
        });
        // Выравниваем супругов на один уровень
        people.forEach(p => {
            if (p.partner && levelMap.has(p.partner)) {
                const maxSpouseLvl = Math.max(levelMap.get(p.id), levelMap.get(p.partner));
                if (levelMap.get(p.id) !== maxSpouseLvl) {
                    levelMap.set(p.id, maxSpouseLvl);
                    changed = true;
                }
            }
        });
    }

    // 2. Группируем по уровням (поколениям)
    const levels = new Map();
    people.forEach(p => {
        const lvl = levelMap.get(p.id) || 0;
        if (!levels.has(lvl)) levels.set(lvl, []);
        levels.get(lvl).push(p);
    });

    const sortedLevels = Array.from(levels.keys()).sort((a, b) => a - b);
    const cardW = 220;
    const spouseGap = 40;
    const familyGap = 90;
    const rowHeight = 200;
    const startY = 80;

    // 3. Внутри каждого поколения ставим супругов рядом и центрируем ряды
    const rows = [];
    let maxRowWidth = 0;

    sortedLevels.forEach((lvl, rowIndex) => {
        const rowPeople = levels.get(lvl);
        // Сортируем по среднему X родителей, чтобы дети располагались под родителями
        rowPeople.sort((a, b) => {
            const getParentX = (person) => {
                const f = people.find(x => x.id === person.fid);
                const m = people.find(x => x.id === person.mid);
                if (f && m) return (f.x + m.x) / 2;
                if (f) return f.x;
                if (m) return m.x;
                return person.x;
            };
            return getParentX(a) - getParentX(b);
        });

        const visited = new Set();
        const blocks = [];

        rowPeople.forEach(p => {
            if (visited.has(p.id)) return;
            visited.add(p.id);
            const spouse = p.partner ? rowPeople.find(s => s.id === p.partner && !visited.has(s.id)) : null;
            if (spouse) {
                visited.add(spouse.id);
                // Мужчина слева, женщина справа (или по текущему порядку)
                if (p.gender === 'female' && spouse.gender === 'male') {
                    blocks.push([spouse, p]);
                } else {
                    blocks.push([p, spouse]);
                }
            } else {
                blocks.push([p]);
            }
        });

        let rowWidth = 0;
        blocks.forEach((b, idx) => {
            rowWidth += b.length === 2 ? (cardW * 2 + spouseGap) : cardW;
            if (idx < blocks.length - 1) rowWidth += familyGap;
        });

        if (rowWidth > maxRowWidth) maxRowWidth = rowWidth;
        rows.push({ blocks, rowWidth, y: startY + rowIndex * rowHeight });
    });

    const centerX = Math.max(500, maxRowWidth / 2 + 120);

    // Применяем координаты с плавной анимацией
    document.querySelectorAll('.card').forEach(c => c.classList.add('smooth-move'));

    rows.forEach(row => {
        let curX = centerX - row.rowWidth / 2;
        row.blocks.forEach(b => {
            b[0].x = Math.round(curX);
            b[0].y = row.y;
            if (b.length === 2) {
                b[1].x = Math.round(curX + cardW + spouseGap);
                b[1].y = row.y;
                curX += cardW * 2 + spouseGap + familyGap;
            } else {
                curX += cardW + familyGap;
            }
        });
    });

    render();
    setTimeout(() => {
        document.querySelectorAll('.card').forEach(c => c.classList.remove('smooth-move'));
        drawLines();
    }, 420);

    // Центрируем камеру на верхнем поколении
    scale = 1;
    panX = (viewport.clientWidth / 2) - centerX;
    panY = 40;
    canvas.classList.add('smooth-pan');
    updateTransform();
    setTimeout(() => canvas.classList.remove('smooth-pan'), 500);

    saveData();
}

// Умные направляющие выравнивания при перетаскивании карточки
function clearGuides() {
    document.querySelectorAll('.guide-line').forEach(g => g.remove());
}

function showGuide(type, pos) {
    const line = document.createElement('div');
    line.className = `guide-line ${type}`;
    if (type === 'horizontal') line.style.top = pos + 'px';
    else line.style.left = pos + 'px';
    canvas.appendChild(line);
}

function applySnapping(card) {
    clearGuides();
    const threshold = 10;
    const cardW = 220;
    let snappedX = card.x;
    let snappedY = card.y;
    let guideX = null;
    let guideY = null;

    people.forEach(other => {
        if (other.id === card.id) return;

        // Выравнивание по горизонтали (верхний край в один ряд)
        if (Math.abs(card.y - other.y) < threshold) {
            snappedY = other.y;
            guideY = other.y;
        }

        // Выравнивание по вертикали (левый край или центр столбца)
        if (Math.abs(card.x - other.x) < threshold) {
            snappedX = other.x;
            guideX = other.x;
        } else if (Math.abs((card.x + cardW / 2) - (other.x + cardW / 2)) < threshold) {
            snappedX = other.x;
            guideX = other.x + cardW / 2;
        }
    });

    card.x = snappedX;
    card.y = snappedY;
    if (guideY !== null) showGuide('horizontal', guideY);
    if (guideX !== null) showGuide('vertical', guideX);
}

function handleEditToggle() {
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
    if (isEditMode) {
        badge.textContent = "Режим редактирования";
        badge.classList.add('admin');
        btnAdd.classList.remove('hidden');
        btnAuto.classList.remove('hidden');
        btnToggle.textContent = "🔓 Готово";
    } else {
        badge.textContent = "Режим просмотра";
        badge.classList.remove('admin');
        btnAdd.classList.add('hidden');
        btnAuto.classList.add('hidden');
        btnToggle.textContent = "🔒 Редактировать";
    }
    if (selectedId) openSidebar(selectedId);
}

async function loadData() {
    try {
        const res = await fetch(`${API_BASE}${BIN_ID}/latest`, {
            headers: { 'X-Master-Key': API_KEY }
        });
        const json = await res.json();
        people = (json.record && Array.isArray(json.record) && json.record.length > 0)
            ? normalizePeopleData(json.record)
            : normalizePeopleData(defaultData);
        statusEl.textContent = "Синхронизировано";
    } catch (e) {
        statusEl.textContent = "Ошибка облака";
        people = normalizePeopleData(defaultData);
    }
    render();
}

async function saveData() {
    statusEl.textContent = "Сохранение...";
    try {
        await fetch(`${API_BASE}${BIN_ID}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'X-Master-Key': API_KEY },
            body: JSON.stringify(people)
        });
        statusEl.textContent = "Сохранено";
    } catch (e) {
        statusEl.textContent = "Ошибка сохранения!";
    }
}

function render() {
    cardsContainer.innerHTML = '';
    people.forEach(p => {
        const el = document.createElement('div');
        el.className = 'card' + (p.gender === 'female' ? ' female' : '') + (p.id === selectedId ? ' selected' : '');
        el.style.left = p.x + 'px';
        el.style.top = p.y + 'px';
        el.dataset.id = p.id;
        el.innerHTML = `<img class="card-avatar" src="${p.photo || DEFAULT_AVATAR}" alt=""><div class="card-info"><div class="card-name">${p.name || 'Без имени'}</div><div class="card-dates">${getDisplayDates(p)}</div></div>`;
        el.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            openSidebar(p.id);
            if (!isEditMode) return;
            draggedCard = p;
            dragOffsetX = (e.clientX - panX) / scale - p.x;
            dragOffsetY = (e.clientY - panY) / scale - p.y;
        });
        cardsContainer.appendChild(el);
    });
    drawLines();
}

function drawLines() {
    linesSvg.innerHTML = '';
    const cardW = 220;

    people.forEach(p => {
        const childEl = cardsContainer.querySelector(`.card[data-id="${p.id}"]`);

        if (p.partner && p.id < p.partner) {
            const spouse = people.find(s => s.id === p.partner);
            if (spouse) {
                const el2 = cardsContainer.querySelector(`.card[data-id="${spouse.id}"]`);
                const h1 = childEl ? childEl.offsetHeight : 78;
                const h2 = el2 ? el2.offsetHeight : 78;
                const leftP = p.x <= spouse.x ? p : spouse;
                const rightP = p.x <= spouse.x ? spouse : p;
                const leftH = p.x <= spouse.x ? h1 : h2;
                const rightH = p.x <= spouse.x ? h2 : h1;
                createPath(`M ${leftP.x + cardW} ${leftP.y + leftH / 2} L ${rightP.x} ${rightP.y + rightH / 2}`, '#94a3b8', true);
            }
        }

        const father = people.find(f => f.id === p.fid);
        const mother = people.find(m => m.id === p.mid);
        const childTopX = p.x + cardW / 2;
        const childTopY = p.y;

        if (father && mother) {
            const fEl = cardsContainer.querySelector(`.card[data-id="${father.id}"]`);
            const mEl = cardsContainer.querySelector(`.card[data-id="${mother.id}"]`);
            const fH = fEl ? fEl.offsetHeight : 78;
            const mH = mEl ? mEl.offsetHeight : 78;

            const leftP = father.x <= mother.x ? father : mother;
            const rightP = father.x <= mother.x ? mother : father;
            const leftH = father.x <= mother.x ? fH : mH;
            const rightH = father.x <= mother.x ? mH : fH;

            const p1X = leftP.x + cardW;
            const p1Y = leftP.y + leftH / 2;
            const p2X = rightP.x;
            const p2Y = rightP.y + rightH / 2;

            const startX = (p1X + p2X) / 2;
            const startY = (p1Y + p2Y) / 2;
            const midY = (startY + childTopY) / 2;

            createPath(`M ${startX} ${startY} C ${startX} ${midY}, ${childTopX} ${midY}, ${childTopX} ${childTopY}`, '#94a3b8', false);
        } else if (father || mother) {
            const parent = father || mother;
            const pEl = cardsContainer.querySelector(`.card[data-id="${parent.id}"]`);
            const pH = pEl ? pEl.offsetHeight : 78;

            const startX = parent.x + cardW / 2;
            const startY = parent.y + pH;
            const midY = (startY + childTopY) / 2;

            createPath(`M ${startX} ${startY} C ${startX} ${midY}, ${childTopX} ${midY}, ${childTopX} ${childTopY}`, '#94a3b8', false);
        }
    });
}

function createPath(d, color, dashed) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', '2.5');
    path.setAttribute('fill', 'none');
    if (dashed) path.setAttribute('stroke-dasharray', '6,6');
    linesSvg.appendChild(path);
}

function handlePhotoUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            const size = 180;
            const c = document.createElement('canvas');
            c.width = size; c.height = size;
            const ctx = c.getContext('2d');
            const minSide = Math.min(img.width, img.height);
            ctx.drawImage(img, (img.width - minSide) / 2, (img.height - minSide) / 2, minSide, minSide, 0, 0, size, size);
            tempPhotoData = c.toDataURL('image/jpeg', 0.75);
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
        document.getElementById('inpBirth').value = p.birthDate || '';
        document.getElementById('inpDeath').value = p.deathDate || '';
        document.getElementById('inpGender').value = p.gender || 'male';
        document.getElementById('inpBio').value = p.bio || '';
        fillSelect('inpFather', p.fid, p.id);
        fillSelect('inpMother', p.mid, p.id);
        fillSelect('inpPartner', p.partner, p.id);
    } else {
        document.getElementById('editFields').classList.add('hidden');
        document.getElementById('photoUploadWrap').classList.add('hidden');
        document.getElementById('viewFields').classList.remove('hidden');
        document.getElementById('viewName').textContent = p.name || 'Не указано';
        document.getElementById('viewDates').textContent = getDisplayDates(p) || 'Не указаны';
        document.getElementById('viewBio').textContent = p.bio || 'Информация пока не добавлена.';
        const rels = [];
        const f = people.find(x => x.id === p.fid);
        const m = people.find(x => x.id === p.mid);
        const s = people.find(x => x.id === p.partner);
        if (f) rels.push("Отец: " + f.name);
        if (m) rels.push("Мать: " + m.name);
        if (s) rels.push("Супруг(а): " + s.name);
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
    p.birthDate = document.getElementById('inpBirth').value;
    p.deathDate = document.getElementById('inpDeath').value;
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
    document.getElementById('sideTitle').textContent = p.name;
    render();
    saveData();
}

function addPerson() {
    const newPerson = {
        id: Date.now(), name: "Новый родственник", gender: "male",
        birthDate: "", deathDate: "", dates: "", bio: "",
        fid: null, mid: null, partner: null, photo: "",
        x: (300 - panX) / scale, y: (150 - panY) / scale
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
        x: parent.x, y: parent.y + 190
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

function updateTransform() { canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`; }
function centerView() { scale = 1; panX = 100; panY = 60; updateTransform(); }

viewport.addEventListener('mousedown', (e) => { isPanning = true; startPanX = e.clientX - panX; startPanY = e.clientY - panY; });
window.addEventListener('mousemove', (e) => {
    if (draggedCard) {
        draggedCard.x = Math.round((e.clientX - panX) / scale - dragOffsetX);
        draggedCard.y = Math.round((e.clientY - panY) / scale - dragOffsetY);
        applySnapping(draggedCard);
        const cardEl = cardsContainer.querySelector(`.card[data-id="${draggedCard.id}"]`);
        if (cardEl) { cardEl.style.left = draggedCard.x + 'px'; cardEl.style.top = draggedCard.y + 'px'; }
        drawLines();
    } else if (isPanning) {
        panX = e.clientX - startPanX; panY = e.clientY - startPanY; updateTransform();
    }
});
window.addEventListener('mouseup', () => {
    if (draggedCard) {
        clearGuides();
        draggedCard = null;
        saveData();
    }
    isPanning = false;
});
viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    scale = Math.min(Math.max(0.3, scale * (e.deltaY < 0 ? 1.1 : 0.9)), 2.5);
    updateTransform();
}, { passive: false });

updateTransform();
loadData();
