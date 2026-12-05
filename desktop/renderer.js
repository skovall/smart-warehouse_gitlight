const $ = id => document.getElementById(id);
let connected = false, busy = false, refreshing = false;
let state, selected, base = localStorage.api || 'http://localhost:8000';
$('api').value = base;
const kinds = { place: 'Размещение', move: 'Перемещение', pick: 'Отбор' };
const esc = x => String(x ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function req(path, body, operator = false) {
    const headers = {'Content-Type':'application/json'};
    if (operator) {
        if (!['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname)) throw Error('Решения оператора доступны через локальный сервер');
        if (!window.warehouseOperator) throw Error('Запустите приложение через Electron');
        headers['X-Operator-Token'] = await window.warehouseOperator.token();
    }
    let r = await fetch(base + path, body ? { method: 'POST', headers, body: JSON.stringify(body) } : {}); let j = await r.json(); if (!r.ok)
    throw Error(typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail)); return j; }
// Не перестраиваем список, если данные не изменились: сохраняем фокус.
function options(id, items) {
    const el = $(id), old = el.value;
    if (!items.length) items = [['', 'Нет подходящих ячеек']];
    const html = items.map(([v,n]) => `<option value="${esc(v)}">${esc(n)}</option>`).join('');
    if (el.dataset.options !== html || !el.options.length) {
        el.innerHTML = html;
        el.dataset.options = html;
        if (items.some(x => String(x[0]) === old)) el.value = old;
    }
    el.disabled = !items[0][0];
}
function availableStock(address, product) {
    const stock = state.stocks.filter(s => s.address === address && Number(s.product_id) === product).reduce((sum,s) => sum+Number(s.qty),0);
    const reserved = state.tasks.filter(t => ['pending','cancel_requested'].includes(t.status) && t.source === address && Number(t.product_id) === product).reduce((sum,t) => sum+Number(t.qty),0);
    return Math.max(0, stock-reserved);
}
function freeSpace(address) {
    const cell = state.cells.find(c => c.address === address);
    const used = state.stocks.filter(s => s.address === address).reduce((sum,s) => sum+Number(s.qty),0);
    const reserved = state.tasks.filter(t => ['pending','cancel_requested'].includes(t.status) && t.target === address).reduce((sum,t) => sum+Number(t.qty),0);
    return Math.max(0, (cell?.capacity || 0)-used-reserved);
}
function sourceCells() {
    const product = Number($('product').value);
    return state.cells.map(c => ({address:c.address, available:availableStock(c.address,product)})).filter(c => c.available > 0).sort((a,b) => b.available-a.available || a.address.localeCompare(b.address));
}
function targetCells() {
    const product = Number($('product').value), kind = $('kind').value;
    return state.cells.filter(c => kind !== 'move' || c.address !== $('source').value).map(c => ({address:c.address, free:freeSpace(c.address), same:state.stocks.some(s => s.address === c.address && Number(s.product_id) === product && s.qty > 0)})).filter(c => c.free > 0).sort((a,b) => Number(b.same)-Number(a.same) || b.free-a.free || a.address.localeCompare(b.address));
}
function updateAddresses() {
    if (!state) return;
    // Только ячейки с положительным доступным остатком выбранного товара.
    const sources = sourceCells();
    options('source', sources.map(c => [c.address, c.address+' — доступно '+c.available+' шт.']));
    if (!sources.some(c => c.address === $('source').value)) $('source').value = sources[0]?.address || ''; 
    options('target', targetCells().map(c => [c.address, c.address+' — свободно '+c.free+' шт.']));
    updateQuantity();
}
function table(items, cols) { return '<table><tr>' + cols.map(x => `<th>${x[0]}</th>`).join('') + '</tr>' + items.map(r => '<tr>' + cols.map(x => `<td>${esc(x[1](r))}</td>`).join('') + '</tr>').join('') + '</table>'; }
// Карта, содержимое ячейки, задания и журнал.
function render() {
    if (!state) return;
    const heat = $('heat').checked;
    $('legend').hidden = !heat;
    const query = $('search').value.trim().toLowerCase();
    const name = id => state.products.find(p => Number(p.id) === Number(id))?.name || '';
    const stocks = address => state.stocks.filter(s => s.address === address);
    let map = '';
    for (const zone of ['A', 'B']) {
        map += `<h3>Зона ${zone}</h3><div class="map">`;
        for (const cell of state.cells.filter(c => c.address.startsWith(zone))) {
            const items = stocks(cell.address);
            const count = items.reduce((sum, item) => sum + item.qty, 0);
            const percent = cell.capacity > 0 ? Math.ceil(100 * count / cell.capacity) : 0;
            const match = query && items.some(s => name(s.product_id).toLowerCase().includes(query));
            const color = heat ? heatColor(percent) : count ? '#d1ebd9' : '#edf1f2';
            const textColor = '#173b39';
            const border = match ? '3px solid #7c3aed' : '1px solid #ccd5d5';
            map += `<button class="cell" data-address="${esc(cell.address)}" style="background:${color};color:${textColor};border:${border}">${esc(cell.address)}<br>${count ? count+' шт.' : 'Пусто'}${heat ? '<br>'+percent+'%' : ''}</button>`;
        }
        map += '</div>';
    }
    if ($('map').dataset.markup !== map) {
        $('map').innerHTML = map;
        $('map').dataset.markup = map;
    }
    for (const button of $('map').querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.dataset.address === selected));
        button.onclick = () => {
            selected = button.dataset.address;
            // Изменяем только состояние выбора; не перестраиваем карту и не прокручиваем страницу.
            for (const b of $('map').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === button));
            renderCellReport();
        };
    }
    renderCellReport();
    $('searchResults').hidden = !query;
    if (query) {
        const found = state.stocks.filter(s => name(s.product_id).toLowerCase().includes(query));
        $('searchResults').innerHTML = '<hr>Результаты поиска:<p>'+(found.map(s => esc(name(s.product_id))+' · '+esc(s.address)+' · '+s.qty).join('<br>') || 'Товар не найден')+'</p>';
    }
    const visible = state.tasks.filter(t => $('filter').value === 'all' || t.status === $('filter').value);
    $('tasks').innerHTML = table(visible, [
        ['№', r => r.id], ['Операция', r => kinds[r.kind]], ['Товар', r => r.name],
        ['Откуда', r => r.source], ['Куда', r => r.target],
        ['План / факт', r => r.qty+' / '+(r.actual ?? '—')], ['Статус', r => taskStatus(r)], ['Действия', r => '']
    ]);
    renderCancelRequests();
    const taskRows = $('tasks').querySelectorAll('tr');
    visible.forEach((t,i) => {
        if (t.status !== 'pending') return;
        const button = document.createElement('button');
        button.textContent = 'Отменить'; button.className = 'cancel';
        button.disabled = !connected || busy;
        button.onclick = () => cancelTask(t.id);
        taskRows[i+1].lastElementChild.append(button);
    });
    if (!visible.length) $('tasks').textContent = 'Нет заданий с выбранным статусом';
    $('journal').innerHTML = table(state.journal, journalCols);
    $('exportJournal').disabled = !connected;
}

function taskStatus(t) {
    return ({done:'Выполнено',pending:t.cancel_decision==='rejected'?'Ожидает (отмена отклонена)':'Ожидает',cancelled:'Отменено',cancel_requested:'Запрошена отмена'})[t.status] || t.status;
}
function renderCancelRequests() {
    const requests = state.tasks.filter(t => t.status === 'cancel_requested');
    $('cancelCount').textContent = requests.length ? 'Заявки на отмену: '+requests.length : 'Заявок на отмену нет';
    $('cancelCount').classList.toggle('attention', requests.length>0);
    const key = JSON.stringify([connected,busy,requests]);
    if ($('cancelRequests').dataset.key === key) return;
    $('cancelRequests').dataset.key = key;
    $('cancelRequests').replaceChildren();
    if (!requests.length) { $('cancelRequests').textContent = 'Нет новых заявок'; return; }
    for (const t of requests) {
        const card = document.createElement('div'); card.className='request-card';
        const info = document.createElement('p');
        info.textContent = '№'+t.id+' · '+kinds[t.kind]+' · '+t.name+' · '+t.qty+' шт.\n'+(t.source||'—')+' → '+(t.target||'—')+'\nПричина: '+(t.cancel_reason||'Не указана');
        card.append(info);
        for (const [approve,label] of [[true,'Принять и отменить'],[false,'Отклонить заявку']]) {
            const b = document.createElement('button'); b.textContent=label; b.type='button';
            b.disabled=busy||!connected; if (approve) b.className='cancel';
            b.onclick=()=>decideCancellation(t.id,approve); card.append(b);
        }
        $('cancelRequests').append(card);
    }
}
async function decideCancellation(id, approve) {
    if (busy || !connected) return;
    if (!window.confirm(approve?'Отменить задание №'+id+'?':'Вернуть задание №'+id+' кладовщику?')) return;
    busy=true; updateQuantity(); renderCancelRequests();
    try {
        await req('/tasks/'+id+'/cancel-decision',{approve},true);
        notice(approve?'Задание отменено':'Заявка отклонена. Задание возвращено кладовщику',true);
        await refresh();
    } catch(e) { notice(e.message); }
    finally { busy=false; updateQuantity(); render(); }
}
const journalCols = [
    ['№ задания', r => r.task_id], ['Операция', r => kinds[r.kind]], ['Товар', r => r.name],
    ['Откуда', r => r.source], ['Куда', r => r.target], ['Кол-во', r => r.qty], ['Время', r => new Date(r.time).toLocaleString('ru-RU')]
];
function downloadCSV(content, filename) {
    const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a'); link.href=url; link.download=filename;
    document.body.append(link); link.click(); link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
}
$('exportJournal').onclick = () => {
    if (!connected || !state) return;
    downloadCSV(CellReport.csvTable(journalCols.map(c=>c[0]),state.journal.map(r=>journalCols.map(c=>c[1](r)))), 'journal-operations.csv');
};

// Таблица и экспорт используют один и тот же снимок остатков /state.
function renderCellReport() {
    $('exportCell').disabled = !connected || !selected || !state;
    if (!state || !selected) {
        $('detail').textContent = 'Выберите ячейку на карте';
        delete $('detail').dataset.report;
        return;
    }
    const items = CellReport.items(state, selected);
    const cols = CellReport.headers.map((header, i) => [header, r => CellReport.values(r)[i]]);
    const heading = '<p><b>Ячейка '+esc(selected)+'</b> · '+items.length+' поз. · '+items.reduce((n,r)=>n+r.qty,0)+' шт.</p>';
    const html = heading + table(items, cols) + (items.length ? '' : '<p>Ячейка пуста</p>');
    if ($('detail').dataset.report !== html) {
        $('detail').innerHTML = html;
        $('detail').dataset.report = html;
    }
}
$('exportCell').onclick = () => {
    if (!connected || !state || !selected) return;
    const content = CellReport.csv(CellReport.items(state, selected));
    downloadCSV(content, 'cell-' + selected.replace(/[^A-Za-z0-9_-]/g,'_') + '.csv');
};
async function refresh() {
    if (refreshing) { if (busy) { await new Promise(resolve=>setTimeout(resolve,100)); return refresh(); } return; }
    refreshing = true;
    try {
    state = await req('/state');
    connected = true;
    $('connection').textContent = '● Сервер подключён';
    options('product', state.products.map(p => [p.id, p.name+' · '+(p.scan_code||p.code)]));
    updateAddresses();
    render();
    updateQuantity();
}
catch (e) {
    console.error('Ошибка обновления:', e);
    $('connection').textContent = connected ? '● Ошибка обновления данных' : '● Нет связи с сервером';
    connected = false;
    $('exportCell').disabled = true;
    $('exportJournal').disabled = true;
    if (state) renderCancelRequests();
    notice(e.message || 'Не удалось загрузить данные');
    updateQuantity();
} finally { refreshing = false; } }
let noticeTimer;
function notice(text, ok = false) { clearTimeout(noticeTimer); $('error').className = ok ? 'ok' : ''; $('error').textContent = text; if (ok)
    noticeTimer = setTimeout(() => { $('error').textContent = ''; }, 4000); }
function fields() { let k = $('kind').value; $('operationHint').textContent = ({place:'Добавить товар в ячейку',move:'Перенести товар между ячейками',pick:'Забрать товар из ячейки'})[k]; $('sl').hidden = k === 'place'; $('tl').hidden = k === 'pick'; $('rec').textContent = k === 'move' ? 'Рекомендовать обе ячейки' : k === 'pick' ? 'Рекомендовать исходную ячейку' : 'Рекомендовать ячейку назначения'; updateAddresses(); updateQuantity(); }
$('kind').onchange = fields;
fields();
$('filter').onchange = render;
$('search').addEventListener('input', render);
// Поле поиска не пересоздаётся при автоматическом обновлении карты.
$('search').addEventListener('search', render);
$('heat').onchange = render;
$('connect').onclick = () => { if (refreshing || busy) return; connected = false; $('exportCell').disabled = true; updateQuantity(); base = $('api').value.replace(/\/$/, ''); localStorage.api = base; refresh(); };
$('form').onsubmit = async (e) => { e.preventDefault(); if (busy || !connected) return; try {
    let kind = $('kind').value;
    if (!updateQuantity())
        throw Error('Проверьте количество');
    busy = true; updateQuantity();
    await req('/tasks', { kind, product_id: +$('product').value, source: kind === 'place' ? null : $('source').value, target: kind === 'pick' ? null : $('target').value, qty: +$('quantity').value });
    $('quantity').value = ''; // очищаем только после успешного создания
    notice('Задание создано', true);
    await refresh();
} catch (e) { notice(e.message); }
finally { busy = false; updateQuantity(); render(); } };
// Рекомендация учитывает товар, количество и резервы.
$('rec').onclick = () => {
    if (!state || !connected || !validNumber()) return;
    const kind = $('kind').value, n = Number($('quantity').value);
    if (kind !== 'place') {
        const source = sourceCells().find(c => c.available >= n && (kind !== 'move' || state.cells.some(t => t.address !== c.address && freeSpace(t.address) >= n)));
        if (!source) return notice('Нет подходящей исходной ячейки для этого количества');
        $('source').value = source.address;
        updateAddresses();
    }
    if (kind !== 'pick') {
        const target = targetCells().find(c => c.free >= n);
        if (!target) return notice('Нет ячейки назначения с достаточным местом');
        $('target').value = target.address;
    }
    selected = kind === 'pick' ? $('source').value : $('target').value;
    updateQuantity(); render();
    notice('Рекомендация: '+(kind === 'move' ? $('source').value+' → '+$('target').value : selected), true);
};
// Цвет зависит от процента заполнения, а не от количества товара.
function heatColor(percent) {
    if (percent === 0)
        return '#8eb69b';
    if (percent <= 25)
        return '#acc5a0';
    if (percent <= 50)
        return '#c8ce9e';
    if (percent <= 75)
        return '#d9c58f';
    if (percent < 100)
        return '#d8ac7c';
    return '#cc8d62';
}
function validNumber() {
    const n = Number($('quantity').value);
    return Number.isSafeInteger(n) && n > 0;
}
// Остаток выбранного товара за вычетом уже выданных заданий.
function updateQuantity() {
    if (!state || !connected || busy) {
        $('submit').disabled = true;
        $('rec').disabled = true;
        return false;
    }
    const kind = $('kind').value;
    const product = Number($('product').value);
    const source = $('source').value;
    const target = $('target').value;
    let max = Infinity;
    const hints = [];
    if (kind !== 'place' && !source || kind !== 'pick' && !target) {
        $('available').textContent = kind !== 'place' && !source ? 'Нет доступных ячеек с выбранным товаром' : 'Нет свободных ячеек назначения';
        $('quantity').removeAttribute('max');
        $('submit').disabled = true;
        $('rec').disabled = !validNumber();
        return false;
    }
    if (kind !== 'place') {
        max = availableStock(source, product);
        hints.push('Доступно товара: '+max+' шт.');
    }
    if (kind !== 'pick') {
        const free = freeSpace(target);
        max = Math.min(max, free);
        hints.push('Свободно в назначении: '+free+' шт.');
    }
    $('rec').disabled = !validNumber();
    $('quantity').max = max;
    const same = kind === 'move' && source === target;
    if (same)
        hints.push('Выберите разные ячейки');
    $('available').textContent = hints.join(' · ');
    const valid = validNumber() && Number($('quantity').value) <= max && !same;
    if (!validNumber()) hints.push('Введите целое положительное количество');
    else if (Number($('quantity').value) > max) hints.push('Максимум: '+max+' шт.');
    $('available').textContent = hints.join(' · ');
    $('submit').disabled = !valid;
    return valid;
}
$('product').onchange = updateAddresses;
$('source').onchange = updateAddresses;
$('target').onchange = updateQuantity;
$('quantity').oninput = updateQuantity;
$('quantity').addEventListener('keydown', e => {
    if (['-', '+', 'e', 'E', '.', ','].includes(e.key))
        e.preventDefault();
});
$('quantity').addEventListener('input', () => {
    if (Number($('quantity').value) < 0)
        $('quantity').value = '';
    updateQuantity();
});
refresh();
setInterval(refresh, 2000);

// Отмена задания не изменяет фактические остатки.
async function cancelTask(id) {
    if (busy || !connected || !window.confirm('Отменить задание №'+id+'?')) return;
    busy = true; updateQuantity();
    try { await req('/tasks/'+id+'/cancel', {}, true); notice('Задание отменено', true); await refresh(); }
    catch(e) { notice(e.message); }
    finally { busy = false; updateQuantity(); render(); }
}
