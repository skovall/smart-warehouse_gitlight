const buttons = [...document.querySelectorAll('[data-mode]')];
const status = document.getElementById('status');
let ready = false;
window.launcher.onReady(() => {
    ready = true;
    buttons.forEach(button => button.disabled = false);
    status.textContent = 'Готово к работе';
});
buttons.forEach(button => button.addEventListener('click', () => {
    if (!ready) return;
    ready = false;
    buttons.forEach(item => item.disabled = true);
    const mode = button.dataset.mode;
    status.textContent = mode === 'install' ? 'Проверка телефона и APK…' : mode === 'exit' ? 'Завершение работы…' : 'Запуск сервера…';
    window.launcher.choose(mode);
}));
document.getElementById('about').addEventListener('click', () => document.getElementById('aboutDialog').showModal());

const installDialog = document.getElementById('installDialog');
const yes = document.getElementById('installYes');
const no = document.getElementById('installNo');
const localDark = document.getElementById('connectionLocalDark');
installDialog.addEventListener('cancel', e => e.preventDefault());
window.launcher.onPrompt(({kind,message}) => {
    const connectionError = kind === 'usb-error';
    const wifi = kind === 'wifi';
    localDark.hidden = !connectionError;
    no.textContent = connectionError ? 'Вернуться в главное меню' : 'Отмена';
    if (connectionError || wifi) {
        const lines = message.split('\n');
        document.getElementById('installTitle').textContent = wifi ? 'Подключение через Wi-Fi' : lines.shift().replace(/\.$/, '');
        document.getElementById('installMessage').textContent = wifi ? 'Сервер запущен.\n\nАдрес для мобильного приложения:\n' + message + '\n\nПодключите телефон и компьютер к одной локальной сети.' : lines.join('\n');
        document.getElementById('warningIcon').hidden = !connectionError;
        document.getElementById('usbHelp').hidden = !connectionError;
        document.getElementById('installChecks').hidden = true;
        installDialog.classList.toggle('usb-error', connectionError);
        status.textContent = wifi ? 'Настройка Wi-Fi' : 'Ошибка USB-подключения';
        yes.textContent = wifi ? 'Продолжить работу' : 'Повторить подключение';
        no.hidden = wifi;
        if (!installDialog.open) installDialog.showModal();
        return;
    }
    document.getElementById('installTitle').textContent = kind === 'confirm' ? 'Установка Android' : kind === 'success' ? 'Установка завершена' : (message.split('\n')[0].replace(/\.$/, ''));
    document.getElementById('installMessage').textContent = kind === 'error' ? message.split('\n').slice(1).join('\n') : message;
    const usbError = kind === 'error' && /^(Телефон не обнаружен|USB-подключение не настроено)/.test(message);
    document.getElementById('warningIcon').hidden = kind !== 'error';
    document.getElementById('usbHelp').hidden = !usbError;
    installDialog.classList.toggle('usb-error', usbError);
    document.getElementById('installChecks').hidden = kind !== 'confirm';
    status.textContent = kind === 'confirm' ? 'Ожидание подтверждения установки' : kind === 'success' ? 'Установка завершена' : 'Ошибка установки';
    yes.textContent = kind === 'confirm' ? 'Установить / обновить' : kind === 'error' ? 'Понятно' : 'ОК';
    no.hidden = kind !== 'confirm';
    if (!installDialog.open) installDialog.showModal();
});
yes.addEventListener('click', () => { installDialog.close(); window.launcher.answer(true); });
no.addEventListener('click', () => { installDialog.close(); status.textContent = 'Установка отменена'; window.launcher.answer(false); });
localDark.addEventListener('click', () => { installDialog.close(); window.launcher.answer('local'); });
window.launcher.onProgress(message => { status.textContent = message; });
