(() => {
    const put = (id, value, state = '') => {
        const el = document.getElementById(id);
        el.textContent = value; el.dataset.state = state;
    };
    async function refresh() {
        try {
            const h = await window.warehouseHealth.read();
            put('healthServer', h.server ? 'Работает' : 'Нет ответа', h.server ? 'ok' : 'bad');
            put('healthDatabase', !h.server ? 'Неизвестно' : h.database ? 'Доступна' : 'Ошибка', !h.server ? 'warn' : h.database ? 'ok' : 'bad');
            const age = h.mobile_age;
            const active = h.server && typeof age === 'number' && age < 15;
            put('healthMobile', h.mode === 'local' ? 'Не требуется' : !h.server ? 'Неизвестно' : active ? 'На связи' : 'Нет активности', h.mode === 'local' ? '' : active ? 'ok' : 'warn');
            put('healthAge', h.server && typeof age === 'number' ? Math.floor(age) + ' сек. назад' : '—');
            put('healthMode', ({usb:'USB', wifi:'Wi-Fi', local:'Только ПК'})[h.mode] || '—');
            put('healthAddress', h.addresses.map(a => a.replace(/^http:\/\//, '').replace(/:8000$/, '') + ':8000').join(', ') || 'Нет адреса');
            put('healthUpdated', 'Проверено: ' + new Date().toLocaleTimeString('ru-RU'));
        } catch {
            for (const id of ['healthServer','healthDatabase','healthMobile','healthAge','healthMode','healthAddress']) put(id, 'Неизвестно', 'warn');
            put('healthUpdated', 'Диагностика недоступна');
        } finally { setTimeout(refresh, 3000); }
    }
    refresh();
})();
