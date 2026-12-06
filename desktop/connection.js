
const { dialog } = require('electron');
const { execFile } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

function selectConnectionMode() {
    const result = dialog.showMessageBoxSync({
        type: 'question',
        title: 'Smart Warehouse',
        message: 'Выберите режим подключения',
        detail: 'USB — через кабель.\nWi-Fi — через локальную сеть.',
        buttons: [
            'USB',
            'Wi-Fi',
            'Только компьютер',
            'Установить / обновить Android',
            'Выход'
        ],
        defaultId: 2,
        cancelId: 4
    });

    return ['usb', 'wifi', 'local', 'install', 'exit'][result];
}

function connectUSB(resourcesRoot) {
    const adbPath = path.join(
        resourcesRoot,
        'platform-tools',
        'adb.exe'
    );

    return new Promise((resolve, reject) => {
        execFile(
            adbPath,
            ['reverse', 'tcp:8000', 'tcp:8000'],
            {
                windowsHide: true,
                timeout: 15000
            },
            (error, stdout, stderr) => {
                if (error) {
                    reject(new Error(
                        stderr || error.message
                    ));
                } else {
                    resolve(stdout);
                }
            }
        );
    });
}

async function installAndroidApp(resourcesRoot, confirmInstall, onProgress = () => {}) {
    const adb = path.join(resourcesRoot, 'platform-tools', 'adb.exe');
    const apk = path.join(resourcesRoot, 'android-apk', 'SmartWarehouse.apk');
    if (!fs.existsSync(adb) || !fs.existsSync(apk)) {
        throw new Error('ADB или APK не найден. Проверьте комплектацию программы.');
    }
    function run(args, timeout = 15000) {
        return new Promise((resolve, reject) => {
            execFile(adb, args, { windowsHide: true, timeout }, (error, stdout, stderr) => {
                if (error) reject(new Error([stdout, stderr, error.message].filter(Boolean).join('\n')));
                else resolve(stdout);
            });
        });
    }
    const output = await run(['-d', 'get-state']);
    if (output.trim() !== 'device') {
        throw new Error('USB-устройство недоступно. Проверьте кабель и разрешение отладки.');
    }
    const serial = (await run(['-d', 'get-serialno'])).trim();
    if (!await confirmInstall(serial)) return false;
    onProgress('Установка APK… Не отключайте телефон.');
    try {
        const result = await run(['-s', serial, 'install', '-r', apk], 180000);
        if (!/^Success\s*$/m.test(result)) throw new Error(result || 'ADB не подтвердил установку.');
    } catch (error) {
        if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE/.test(error.message)) throw new Error('Подпись APK несовместима. Старое приложение не удалено.');
        if (/INSTALL_FAILED_VERSION_DOWNGRADE/.test(error.message)) throw new Error('На телефоне установлена более новая версия.');
        throw error;
    }
    return true;
}

function getNetworkAddresses() {
    const interfaces = os.networkInterfaces();
    const addresses = [];

    for (const [name, entries] of Object.entries(interfaces)) {
        for (const entry of entries || []) {
            if (
                entry.family === 'IPv4' &&
                !entry.internal &&
                !entry.address.startsWith('169.254.')
            ) {
                addresses.push(
                    `${name}: http://${entry.address}:8000`
                );
            }
        }
    }

    return addresses;
}

module.exports = {
    selectConnectionMode,
    connectUSB,
    installAndroidApp,
    getNetworkAddresses
};
