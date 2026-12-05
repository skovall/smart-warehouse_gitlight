const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('warehouseOperator', {token: () => ipcRenderer.invoke('warehouse-operator-token')});
