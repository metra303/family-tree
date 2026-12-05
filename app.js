const BIN_ID = "6b13f6039ae09061bb996dd8";
const API_KEY = "$2a$10$2QB6teGNogfnM2SdUCThFuzcVdopez3svnihVL1my4xBKxpfyMS4y";
const ADMIN_PASSWORD = "123";

const SVG_NS = "http://www." + "w3.org" + "/2000/svg";
const API_BASE = "https://api." + "jsonbin.io" + "/v3/b/";
const DEFAULT_AVATAR = "data:image/svg+xml;utf8,<svg xmlns='" + SVG_NS + "' viewBox='0 0 100 100'><rect width='100' height='100' fill='%23cbd5e1'/><circle cx='50' cy='38' r='18' fill='%23ffffff'/><path d='M20 88 C20 65, 80 65, 80 88' fill='%23ffffff'/></svg>";

let people = [];
let selectedId = null;
let isEditMode = false;
let tempPhotoData = "";
let currentSearchMatches = [];

let scale = 1, panX = 100, panY = 60;
let isPanning = false, startPanX = 0, startPanY = 0;
let draggedCard = null, dragOffsetX = 0, dragOffsetY = 0;

const viewport = document.getElementById('viewport');
const canvas = document.getElementById('canvas');
const cardsContainer = document.getElementById('cards');
const linesSvg = document.getElementById('lines');
const sidebar = document.getElementById('sidebar');
const statusEl = document.getElementById('syncStatus');

const defaultData = [
    { id: 1, name: "Иванов Иван Петрович", gender: "male", birthDate: "1950-05-12", deathDate: "2020-11-03", bio: "Основатель ветки.", fid: null, mid: null, partner: 2, photo: "", x: 180, y: 80 },
    { id: 2, name: "Иванова Мария Сергеевна", gender: "female", birthDate: "1953-08-24", deathDate: "", bio: "Учительница.", fid: null, mid: null, partner: 1, photo: "", x: 480, y: 80 },
    { id: 3, name: "Иванов Алексей Иванович", gender: "male", birthDate: "1980-02-15", deathDate: "", bio: "Старший сын.", fid: 1, mid: 2, partner: null, photo: "", x: 330, y: 270 }
];

function formatDateRu(isoStr) {
    if (!isoStr) return "";
    const parts = isoStr.split("-");
    if (parts.length !== 3) return isoStr;
    return parts[2] + "." + parts[1] + "." + parts[0];
}

function getDisplayDates(p) {
    if (p.birthDate || p.deathDate) {
        const b = formatDateRu(p.birthDate) || "?";
        const d = p.deathDate ? formatDateRu(p.deathDate) : "н.в.";
        return b + " — " + d;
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

// Поиск по ФИО с плавным наведением
function handleSearch(query) {
    const resBox = document.getElementById('searchResults');
    const q = query.trim().toLowerCase();
    if (!q) {
        resBox.classList.add('hidden');
        currentSearchMatches = [];
        return;
    }
    currentSearchMatches = people.filter(p => (p.name || '').toLowerCase().includes(q));
    if (currentSearchMatches.length === 0) {
        resBox.innerHTML = '<div class="search-empty">Никого не найдено</div>';
    } else {
        resBox.innerHTML = currentSearchMatches.map(p => `
            <div class="search-item" onclick="focusOnPerson(${p.id})">
                <img src="${p.photo || DEFAULT_AVATAR}" alt="">
                <div class="search-item-info">
                    <div class="search-item-name">${p.name || 'Без имени'}</div>
                    <div class="search-item-dates">${getDisplayDates(p)}</div>
                </div>
            </div>
        `).join('');
    }
    resBox.classList.remove('hidden');
}

function selectFirstSearchResult() {
    if (currentSearchMatches.length > 0) {
        focusOnPerson(currentSearchMatches[0].id);
    }
}

function focusOnPerson(id) {
    const p = people.find(item => item.id === id);
    if (!p) return;
    document.getElementById('searchResults').classList.add('hidden');
    document.getElementById('searchInput').value = '';
    currentSearchMatches = [];

    const cardEl = cardsContainer.querySelector('.card[data-id="' + p.id + '"]');
    const cardW = 220;
    const cardH = cardEl ? cardEl.offsetHeight : 78;

    scale = 1;
    const availableW = viewport.clientWidth - 350;
    const centerW = availableW > 300 ? availableW : viewport.clientWidth;
    panX = Math.round(centerW / 2 - (p.x + cardW / 2) * scale);
    panY = Math.round(viewport.clientHeight / 2 - (p.y + cardH / 2) * scale);

    canvas.classList.add('smooth-pan');
    updateTransform();
    setTimeout(() => canvas.classList.remove('smooth-pan'), 480);

    openSidebar(p.id);
}

document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) {
        document.getElementById('searchResults').classList.add('hidden');
    }
});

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
    const btnToggle = document.getElementById('btnToggleEdit');
    if (isEditMode) {
        badge.textContent = "Режим редактирования";
        badge.classList.add('admin');
        btnAdd.classList.remove('hidden');
        btnToggle.textContent = "🔓 Завершить правки";
    } else {
        badge.textContent = "Режим просмотра";
        badge.classList.remove('admin');
        btnAdd.classList.add('hidden');
        btnToggle.textContent = "🔒 Редактировать";
    }
    if (selectedId) openSidebar(selectedId);
}

async function loadData() {
    try {
        const res = await fetch(API_BASE + BIN_ID + "/latest", {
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
        await fetch(API_BASE + BIN_ID, {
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
        el.innerHTML = '<img class="card-avatar" src="' + (p.photo || DEFAULT_AVATAR) + '" alt=""><div class="card-info"><div class="card-name">' + (p.name || 'Без имени') + '</div><div class="card-dates">' + getDisplayDates(p) + '</div></div>';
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
        const childEl = cardsContainer.querySelector('.card[data-id="' + p.id + '"]');
        if (p.partner && p.id < p.partner) {
            const spouse = people.find(s => s.id === p.partner);
            if (spouse) {
                const el2 = cardsContainer.querySelector('.card[data-id="' + spouse.id + '"]');
                const h1 = childEl ? childEl.offsetHeight : 78;
                const h2 = el2 ? el2.offsetHeight : 78;
                const leftP = p.x <= spouse.x ? p : spouse;
                const rightP = p.x <= spouse.x ? spouse : p;
                const leftH = p.x <= spouse.x ? h1 : h2;
                const rightH = p.x <= spouse.x ? h2 : h1;
                createPath('M ' + (leftP.x + cardW) + ' ' + (leftP.y + leftH / 2) + ' L ' + rightP.x + ' ' + (rightP.y + rightH / 2), '#94a3b8', true);
            }
        }
        const father = people.find(f => f.id === p.fid);
        const mother = people.find(m => m.id === p.mid);
        const childTopX = p.x + cardW / 2;
        const childTopY = p.y;
        if (father && mother) {
            const fEl = cardsContainer.querySelector('.card[data-id="' + father.id + '"]');
            const mEl = cardsContainer.querySelector('.card[data-id="' + mother.id + '"]');
            const fH = fEl ? fEl.offsetHeight : 78;
            const mH = mEl ? mEl.offsetHeight : 78;
            const leftP = father.x <= mother.x ? father : mother;
            const rightP = father.x <= mother.x ? mother : father;
            const leftH = father.x <= mother.x ? fH : mH;
            const rightH = father.x <= mother.x ? mH : fH;
            const startX = ((leftP.x + cardW) + rightP.x) / 2;
            const startY = ((leftP.y + leftH / 2) + (rightP.y + rightH / 2)) / 2;
            const midY = (startY + childTopY) / 2;
            createPath('M ' + startX + ' ' + startY + ' C ' + startX + ' ' + midY + ', ' + childTopX + ' ' + midY + ', ' + childTopX + ' ' + childTopY, '#94a3b8', false);
        } else if (father || mother) {
            const parent = father || mother;
            const pEl = cardsContainer.querySelector('.card[data-id="' + parent.id + '"]');
            const startX = parent.x + cardW / 2;
            const startY = parent.y + (pEl ? pEl.offsetHeight : 78);
            const midY = (startY + childTopY) / 2;
            createPath('M ' + startX + ' ' + startY + ' C ' + startX + ' ' + midY + ', ' + childTopX + ' ' + midY + ', ' + childTopX + ' ' + childTopY, '#94a3b8', false);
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

function updateTransform() { canvas.style.transform = 'translate(' + panX + 'px, ' + panY + 'px) scale(' + scale + ')'; }
function centerView() { scale = 1; panX = 100; panY = 60; updateTransform(); }

viewport.addEventListener('mousedown', (e) => { isPanning = true; startPanX = e.clientX - panX; startPanY = e.clientY - panY; });
window.addEventListener('mousemove', (e) => {
    if (draggedCard) {
        draggedCard.x = Math.round((e.clientX - panX) / scale - dragOffsetX);
        draggedCard.y = Math.round((e.clientY - panY) / scale - dragOffsetY);
        const cardEl = cardsContainer.querySelector('.card[data-id="' + draggedCard.id + '"]');
        if (cardEl) { cardEl.style.left = draggedCard.x + 'px'; cardEl.style.top = draggedCard.y + 'px'; }
        drawLines();
    } else if (isPanning) {
        panX = e.clientX - startPanX; panY = e.clientY - startPanY; updateTransform();
    }
});
window.addEventListener('mouseup', () => { if (draggedCard) { draggedCard = null; saveData(); } isPanning = false; });
viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    scale = Math.min(Math.max(0.3, scale * (e.deltaY < 0 ? 1.1 : 0.9)), 2.5);
    updateTransform();
}, { passive: false });

updateTransform();
loadData();
