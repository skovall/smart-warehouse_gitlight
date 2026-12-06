(() => {
 const $ = id => document.getElementById(id);
 const dialog = $('connectionDialog');
 $('connectionPrimary').onclick = () => dialog.close();
 async function show() {
   try {
     const data = await window.warehouseConnection.read();
     if (data?.kind !== 'usb-ok') return;
     dialog.dataset.warning = 'false';
     $('connectionIcon').textContent = '✓';
     $('connectionTitle').textContent = 'Телефон подключён';
     $('connectionDescription').textContent = 'USB-подключение успешно настроено.';
     $('connectionDetails').textContent = 'USB-подключение установлено\nАдрес сервера на телефоне:\nhttp://127.0.0.1:8000\nОткройте SmartWarehouse на телефоне.';
     $('connectionSteps').hidden = $('connectionMenu').hidden = $('connectionLocal').hidden = true;
     $('connectionPrimary').textContent = 'Продолжить работу';
     dialog.showModal();
   } catch (error) { console.error('Connection notice:', error); }
 }
 show();
})();
