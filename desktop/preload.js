const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('warehouseOperator', {token: () => ipcRenderer.invoke('warehouse-operator-token')});

contextBridge.exposeInMainWorld('warehouseHealth', { read: () => ipcRenderer.invoke('warehouse-health') });

contextBridge.exposeInMainWorld('warehouseMenu', { open: () => ipcRenderer.invoke('warehouse-menu') });

contextBridge.exposeInMainWorld('warehouseConnection', { read: () => ipcRenderer.invoke('warehouse-connection') });

contextBridge.exposeInMainWorld('warehouseBackup', {run: (action,name) => ipcRenderer.invoke('warehouse-backup',action,name)});
