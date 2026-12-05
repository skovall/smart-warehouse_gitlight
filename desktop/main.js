const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
ipcMain.handle('warehouse-operator-token', () => process.env.WAREHOUSE_OPERATOR_TOKEN || fs.readFileSync(path.join(__dirname, '..', 'server', '.operator-token'), 'utf8').trim());
app.whenReady().then(() => {
    const w = new BrowserWindow({ width: 1400, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js') } });
    w.webContents.session.on('will-download', (event, item, contents) => {
        if (contents === w.webContents && item.getFilename().endsWith('.csv')) {
            item.setSaveDialogOptions({defaultPath:item.getFilename(), filters:[{name:'CSV',extensions:['csv']}]});
        }
    });
    w.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
