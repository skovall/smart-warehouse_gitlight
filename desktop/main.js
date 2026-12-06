
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const { spawn, execFile } = require('node:child_process');

const {
    connectUSB,
    installAndroidApp,
    getNetworkAddresses
} = require('./connection');

function detectAndroidUSB() {
    if (process.platform !== 'win32') return Promise.resolve(false);
    const script = "$ErrorActionPreference='Stop'; $d=Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -like 'USB*' -and ($_.FriendlyName -match 'Android|ADB|Samsung Mobile|Google Pixel|Xiaomi|Motorola|OnePlus|Huawei') }; if ($d) { 'ANDROID_USB_PRESENT' }";
    return new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {windowsHide:true, timeout:5000}, (error, stdout) => resolve(!error && stdout.includes('ANDROID_USB_PRESENT'))));
}
async function friendlyInstallError(raw) {
    if (/no devices|device not found|no device/i.test(raw)) {
        const detected = await detectAndroidUSB();
        return detected ? 'USB-подключение не настроено.\nWindows обнаружила возможное Android-устройство, но связь через ADB недоступна.' : 'Телефон не обнаружен.\nНе удалось установить связь с Android-устройством.';
    }
    const rules = [
        [/no devices|device not found|no device/i, 'Телефон не подключён.\nПодключите телефон через USB, разблокируйте экран и проверьте отладку по USB. Затем повторите попытку.'],
        [/unauthorized/i, 'Нет разрешения на USB-отладку.\nПодтвердите запрос на экране телефона и повторите попытку.'],
        [/more than one|multiple devices/i, 'Подключено несколько устройств.\nОставьте подключённым только один телефон.'],
        [/offline|USB-устройство недоступно/i, 'Телефон недоступен.\nПроверьте кабель и разрешение USB-отладки.'],
        [/UPDATE_INCOMPATIBLE|Подпись APK несовместима/i, 'Несовместимая подпись APK.\nСтарое приложение не удалено. Используйте APK с исходной подписью.'],
        [/VERSION_DOWNGRADE|более новая версия/i, 'На телефоне установлена более новая версия.\nИспользуйте актуальный APK.'],
        [/INSUFFICIENT_STORAGE/i, 'Недостаточно памяти.\nОсвободите место на телефоне и повторите попытку.'],
        [/ADB или APK не найден|ENOENT/i, 'Установочные файлы не найдены.\nПроверьте комплектацию SmartWarehouse.'],
        [/timeout|timed out|SIGTERM/i, 'Превышено время ожидания.\nПроверьте подключение и повторите попытку.']
    ];
    return rules.find(([pattern]) => pattern.test(raw))?.[1] || 'Не удалось установить приложение.\nПроверьте подключение телефона и повторите попытку.';
}

let connectionMode = 'local';

let serverProcess = null;
let mainWindow = null;
let launcherWindow = null;
let pendingChoice = null;
let operatorToken = null;
let serverError = null;
let returning = false;
let backupBusy = false;
let installAnswer = null;

const projectRoot = path.join(__dirname, '..');

const resourcesRoot = app.isPackaged
    ? process.resourcesPath
    : projectRoot;

const storageDir = path.join(
    process.env.LOCALAPPDATA || app.getPath('userData'),
    'SmartWarehouse'
);

const databasePath = path.join(
    storageDir,
    'warehouse_v2.db'
);

const tokenPath = path.join(
    storageDir,
    '.operator-token'
);

const logsDir = path.join(storageDir, 'logs');

function prepareStorage() {
    fs.mkdirSync(storageDir, { recursive: true });
    fs.mkdirSync(logsDir, { recursive: true });

    const initialDatabase = app.isPackaged
        ? path.join(resourcesRoot, 'initial', 'warehouse_v2.db')
        : path.join(projectRoot, 'server', 'warehouse_v2.db');

    if (!fs.existsSync(databasePath)) {
        if (!fs.existsSync(initialDatabase)) {
            throw new Error('Исходная база данных не найдена.');
        }

        fs.copyFileSync(
            initialDatabase,
            databasePath,
            fs.constants.COPYFILE_EXCL
        );
    }

    if (!fs.existsSync(tokenPath)) {
        fs.writeFileSync(
            tokenPath,
            crypto.randomBytes(32).toString('hex'),
            { flag: 'wx' }
        );
    }

    operatorToken = fs.readFileSync(
        tokenPath,
        'utf8'
    ).trim();

    if (!operatorToken) {
        throw new Error('Токен оператора отсутствует.');
    }
}

function checkServer() {
    return new Promise(resolve => {
        const request = http.get(
            'http://127.0.0.1:8000/state',
            response => {
                response.resume();
                resolve(response.statusCode === 200);
            }
        );

        request.on('error', () => resolve(false));

        request.setTimeout(1500, () => {
            request.destroy();
            resolve(false);
        });
    });
}

function checkPort() {
    return new Promise(resolve => {
        const socket = require('node:net').createConnection({
            host: '127.0.0.1',
            port: 8000
        });

        socket.setTimeout(1000);

        socket.once('connect', () => {
            socket.destroy();
            resolve(true);
        });

        socket.once('error', () => {
            socket.destroy();
            resolve(false);
        });

        socket.once('timeout', () => {
            socket.destroy();
            resolve(true);
        });
    });
}

async function startServer() {
    serverError = null;
    if (await checkPort()) {
        throw new Error(
            'Порт 8000 уже занят. Закройте ранее запущенный сервер.'
        );
    }

    const serverPath = app.isPackaged
        ? path.join(
            resourcesRoot,
            'server',
            'warehouse-server.exe'
        )
        : path.join(
            projectRoot,
            'dist',
            'warehouse-server',
            'warehouse-server.exe'
        );

    if (!fs.existsSync(serverPath)) {
        throw new Error('Исполняемый файл сервера не найден.');
    }

    const logPath = path.join(logsDir, 'server.log');
    const logFile = fs.openSync(logPath, 'a');

    try {
        serverProcess = spawn(serverPath, [], {
            cwd: storageDir,
            windowsHide: true,

            stdio: ['ignore', logFile, logFile],

            env: {
                ...process.env,
                WAREHOUSE_DB: databasePath,
                WAREHOUSE_MODE: connectionMode,
                WAREHOUSE_DATA_DIR: path.join(
                    resourcesRoot,
                    'data'
                ),
                WAREHOUSE_OPERATOR_TOKEN: operatorToken,
                WAREHOUSE_BIND_HOST:
                    connectionMode === 'wifi'
                        ? '0.0.0.0'
                        : '127.0.0.1'
            }
        });
    } finally {
        fs.closeSync(logFile);
    }

    serverProcess.on('error', error => {
        serverError = error.message;
    });

    serverProcess.on('exit', code => {
        serverError = `Сервер завершился. Код: ${code}`;
    });

    for (let attempt = 0; attempt < 60; attempt++) {
        if (serverError) {
            throw new Error(serverError);
        }

        if (await checkServer()) {
            return;
        }

        await new Promise(resolve => setTimeout(resolve, 500));
    }

    throw new Error('Сервер не ответил за отведённое время.');
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1400,
        height: 900,
        title: 'Smart Warehouse',

        icon: path.join(
            __dirname,
            'assets',
            'warehouse_icon.ico'
        ),

        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            preload: path.join(__dirname, 'preload.js')
        }
    });

    const win = mainWindow;
    win.on('close', event => { if (backupBusy) event.preventDefault(); });
    const session = win.webContents.session;
    const downloadHandler = (event, item, contents) => {
            if (
                contents === win.webContents &&
                item.getFilename().endsWith('.csv')
            ) {
                item.setSaveDialogOptions({
                    defaultPath: item.getFilename(),
                    filters: [
                        { name: 'CSV', extensions: ['csv'] }
                    ]
                });
            }
        };
    session.on('will-download', downloadHandler);
    win.on('closed', () => { session.removeListener('will-download', downloadHandler); mainWindow = null; if (!returning && !launcherWindow?.isVisible()) app.quit(); });

    mainWindow.loadFile(
        path.join(__dirname, 'index.html')
    );
}

function createLauncher() {
    launcherWindow = new BrowserWindow({
        width: 580, height: 760, minWidth: 420, minHeight: 540,
        show: false, autoHideMenuBar: true,
        title: 'SmartWarehouse V5.8', backgroundColor: '#101d2e',
        icon: path.join(__dirname, 'assets', 'warehouse_icon.ico'),
        webPreferences: {
            contextIsolation: true, nodeIntegration: false, sandbox: true,
            preload: path.join(__dirname, 'launcher-preload.js')
        }
    });
    launcherWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    launcherWindow.webContents.on('will-navigate', event => event.preventDefault());
    launcherWindow.once('ready-to-show', () => launcherWindow?.show());
    launcherWindow.on('close', event => {
        if (appQuitting) return;
        if (pendingChoice) {
            event.preventDefault();
            const resolve = pendingChoice;
            pendingChoice = null;
            resolve('exit');
        } else if (!mainWindow && !appQuitting) {
            event.preventDefault();
        }
    });
    launcherWindow.on('closed', () => { launcherWindow = null; });
    return launcherWindow.loadFile(path.join(__dirname, 'launcher.html'));
}

let appQuitting = false;
function waitForChoice() {
    return new Promise(resolve => {
        pendingChoice = resolve;
        launcherWindow.webContents.send('launcher:ready');
    });
}

function stopServer() {
    if (serverProcess && !serverProcess.killed) {
        serverProcess.kill();
    }
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    ipcMain.handle(
        'warehouse-operator-token',
        () => operatorToken
    );

    let connectionNotice = null;
    ipcMain.handle('warehouse-connection', event => {
        if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame || returning) return null;
        const notice = connectionNotice;
        connectionNotice = null;
        return notice;
    });

    ipcMain.handle('warehouse-backup', async (event, action, name) => {
        if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame || returning || backupBusy) throw new Error('Операция недоступна');
        if (action === 'folder') {
            const folder = path.join(storageDir, 'backups');
            fs.mkdirSync(folder, {recursive:true});
            if (await shell.openPath(folder)) throw new Error('Не удалось открыть папку');
            return {};
        }
        if (!['list','create','delete','restore'].includes(action)) throw new Error('Неизвестная операция');
        if (action === 'restore' && connectionMode !== 'local') throw new Error('Для восстановления выберите режим «Только компьютер»');
        if (['delete','restore'].includes(action) && (typeof name !== 'string' || !/^warehouse_(auto|manual|protect)_[0-9]{8}T[0-9]{12}_[0-9a-f]{8}\.db$/.test(name))) throw new Error('Некорректное имя копии');
        const route = '/backups' + (['delete','restore'].includes(action) ? '/' + encodeURIComponent(name) : '') + (action === 'restore' ? '/restore' : '');
        backupBusy = true;
        try {
            const result = await new Promise((resolve,reject) => {
                const req = http.request('http://127.0.0.1:8000'+route, {method: action==='list'?'GET':action==='delete'?'DELETE':'POST',headers:{'X-Operator-Token':operatorToken}}, res => {
                    let body=''; res.setEncoding('utf8');
                    res.on('data', chunk => {body+=chunk; if(body.length>4000000) req.destroy(new Error('Ответ слишком большой'));});
                    res.on('error',reject);
                    res.on('end',()=>{try {const data=JSON.parse(body); if(res.statusCode!==200) reject(new Error(typeof data.detail==='string'?data.detail:'Ошибка резервного копирования')); else resolve(data);}catch(e){reject(e);}});
                });
                req.on('error',reject); req.end();
            });
            if (action === 'restore') setTimeout(()=>mainWindow?.reload(), 500);
            return result;
        } finally {backupBusy=false;}
    });
    ipcMain.handle('warehouse-health', async event => {
        if (!mainWindow || event.sender !== mainWindow.webContents ||
            event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error('Forbidden');
        const info = { mode: connectionMode, addresses: connectionMode === 'wifi'
            ? getNetworkAddresses() : ['127.0.0.1'], version: '5.8' };
        return new Promise(resolve => {
            const fail = () => resolve({ ...info, server: false, database: null, mobile_age: null });
            const req = http.get('http://127.0.0.1:8000/health', {
                headers: { 'X-Operator-Token': operatorToken }
            }, res => {
                let body = '';
                res.setEncoding('utf8');
                res.on('data', chunk => { body += chunk; if (body.length > 8192) req.destroy(); });
                res.on('error', fail);
                res.on('end', () => {
                    try {
                        const data = JSON.parse(body);
                        if (res.statusCode !== 200 || data.server !== true) return fail();
                        resolve({ ...info, server: true, database: data.database, mobile_age: data.mobile_age });
                    } catch { fail(); }
                });
            });
            req.on('error', fail);
            req.on('close', fail);
            req.setTimeout(2000, () => { req.destroy(); fail(); });
        });
    });

    ipcMain.on('launcher:choose', (event, mode) => {
        if (!launcherWindow || event.sender !== launcherWindow.webContents ||
            event.senderFrame !== launcherWindow.webContents.mainFrame ||
            !pendingChoice || !['usb', 'wifi', 'local', 'install', 'exit'].includes(mode)) return;
        const resolve = pendingChoice;
        pendingChoice = null;
        resolve(mode);
    });
    app.on('second-instance', () => {
        if (launcherWindow && !launcherWindow.isDestroyed() && !mainWindow) {
            if (launcherWindow.isMinimized()) launcherWindow.restore();
            launcherWindow.focus();
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) {
                mainWindow.restore();
            }

            mainWindow.focus();
        }
    });

    const validLauncher = event => launcherWindow && event.sender === launcherWindow.webContents && event.senderFrame === launcherWindow.webContents.mainFrame;
    ipcMain.on('launcher:answer', (event, answer) => {
        if (!validLauncher(event) || !installAnswer) return;
        const resolve = installAnswer; installAnswer = null; resolve(answer === true || answer === "local" ? answer : false);
    });
    function installPrompt(kind, message) {
        return new Promise(resolve => {
            installAnswer = resolve;
            launcherWindow.webContents.send('launcher:prompt', {kind, message});
        });
    }
    async function menuLoop() {
        try {
            if (!launcherWindow) await createLauncher();
            launcherWindow.show();
            while (true) {
                connectionMode = await waitForChoice();
                connectionNotice = null;
                if (connectionMode === 'usb') {
                    let connected = false;
                    while (!connected) {
                        try {
                            await connectUSB(resourcesRoot);
                            connected = true;
                        } catch (error) {
                            const raw = String(error.message || error);
                            try { fs.mkdirSync(logsDir, {recursive:true}); fs.appendFileSync(path.join(logsDir, 'usb-connection.log'), new Date().toISOString() + ' ' + raw + '\n'); } catch {}
                            const message = (await friendlyInstallError(raw)).replace(/Не удалось установить приложение/g, 'Не удалось подключить телефон').replace(/Установочные файлы/g, 'Файлы подключения');
                            const answer = await installPrompt('usb-error', message);
                            if (answer === 'local') { connectionMode = 'local'; break; }
                            if (!answer) break;
                        }
                    }
                    if (connectionMode === 'local') break;
                    if (!connected) continue;
                    connectionNotice = {kind:'usb-ok'};
                    break;
                }
                if (connectionMode !== 'install') break;
                try {
                    if (await installAndroidApp(resourcesRoot,
                        serial => installPrompt('confirm', 'Устройство: ' + serial + '\nПри совместимой подписи данные сохраняются.'),
                        message => launcherWindow.webContents.send('launcher:progress', message))) {
                        await installPrompt('success', 'Приложение успешно установлено или обновлено.');
                    }
                } catch (error) {
                    const raw = String(error.message || error);
                    try {
                        fs.mkdirSync(logsDir, { recursive: true });
                        fs.appendFileSync(path.join(logsDir, 'android-install.log'), new Date().toISOString() + ' ' + raw + '\n', 'utf8');
                    } catch (logError) { console.error(logError); }
                    await installPrompt('error', await friendlyInstallError(raw));
                }
            }
            if (connectionMode === 'exit') {
                app.quit();
                return;
            }

            prepareStorage();
            await startServer();
            if (connectionMode === 'wifi') {
                const addresses = getNetworkAddresses();
                await installPrompt('wifi', addresses.join('\n') || 'Сетевые адреса не найдены. Проверьте подключение к сети.');
            }
            createWindow();
            launcherWindow.hide();


        } catch (error) {
            stopServer();

            dialog.showErrorBox(
                'Ошибка запуска Smart Warehouse',
                error.message
            );

            app.quit();
        }
    }
    app.whenReady().then(menuLoop);
    ipcMain.handle('warehouse-menu', async event => {
        if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame || returning || backupBusy) return false;
        returning = true;
        try {
            const child = serverProcess;
            if (child && child.exitCode === null && child.signalCode === null) {
                await new Promise((resolve, reject) => {
                    const timer = setTimeout(() => { child.removeListener('exit', exited); reject(new Error('Сервер не остановился.')); }, 10000);
                    function exited() { clearTimeout(timer); resolve(); }
                    child.once('exit', exited);
                    child.kill();
                });
            }
            serverProcess = null;
            for (let i = 0; i < 20 && await checkPort(); i++) await new Promise(r => setTimeout(r, 250));
            if (await checkPort()) throw new Error('Порт 8000 занят.');
            launcherWindow.show();
            const oldWindow = mainWindow;
            await new Promise(resolve => {
                oldWindow.once('closed', resolve);
                oldWindow.destroy();
            });
            returning = false;
            void menuLoop();
            return true;
        } catch (error) { returning = false; throw error; }
    });

    app.on('before-quit', () => { appQuitting = true; pendingChoice = null; stopServer(); });
    app.on('window-all-closed', () => { if (!returning) app.quit(); });
}
