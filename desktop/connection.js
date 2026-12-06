
const { dialog } = require('electron');
const { execFile } = require('node:child_process');
const path = require('node:path');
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
            'Выход'
        ],
        defaultId: 2,
        cancelId: 3
    });

    return ['usb', 'wifi', 'local', 'exit'][result];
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
    getNetworkAddresses
};
