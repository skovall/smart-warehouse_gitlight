
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const { spawn } = require('node:child_process');

const {
    selectConnectionMode,
    connectUSB,
    getNetworkAddresses
} = require('./connection');

let connectionMode = 'local';

let serverProcess = null;
let mainWindow = null;
let operatorToken = null;
let serverError = null;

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

    mainWindow.webContents.session.on(
        'will-download',
        (event, item, contents) => {
            if (
                contents === mainWindow.webContents &&
                item.getFilename().endsWith('.csv')
            ) {
                item.setSaveDialogOptions({
                    defaultPath: item.getFilename(),
                    filters: [
                        { name: 'CSV', extensions: ['csv'] }
                    ]
                });
            }
        }
    );

    mainWindow.loadFile(
        path.join(__dirname, 'index.html')
    );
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

    app.on('second-instance', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) {
                mainWindow.restore();
            }

            mainWindow.focus();
        }
    });

    app.whenReady().then(async () => {
        try {
            connectionMode = selectConnectionMode();

            if (connectionMode === 'exit') {
                app.quit();
                return;
            }

            prepareStorage();
            await startServer();
            createWindow();

            if (connectionMode === 'usb') {
                try {
                    await connectUSB(resourcesRoot);

                    dialog.showMessageBox(mainWindow, {
                        type: 'info',
                        title: 'USB-подключение',
                        message: 'Телефон подключён',
                        detail: 'Адрес сервера:\nhttp://127.0.0.1:8000'
                    });

                } catch (error) {
                    dialog.showMessageBox(mainWindow, {
                        type: 'warning',
                        title: 'USB-подключение',
                        message: 'Не удалось подключить телефон',
                        detail: error.message
                    });
                }
            }

            if (connectionMode === 'wifi') {
                const addresses = getNetworkAddresses();

                dialog.showMessageBox(mainWindow, {
                    type: 'info',
                    title: 'Wi-Fi-подключение',
                    message: 'Адрес сервера для телефона',
                    detail: addresses.length
                        ? addresses.join('\n')
                        : 'Сетевые адреса не найдены.'
                });
            }
        } catch (error) {
            stopServer();

            dialog.showErrorBox(
                'Ошибка запуска Smart Warehouse',
                error.message
            );

            app.quit();
        }
    });

    app.on('before-quit', stopServer);
    app.on('window-all-closed', () => app.quit());
}
