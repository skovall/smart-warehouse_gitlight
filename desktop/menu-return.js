const menuButton = document.getElementById('menuReturn');
const menuConfirm = document.getElementById('menuConfirm');
menuButton.addEventListener('click', () => { menuConfirm.returnValue = 'cancel'; menuConfirm.showModal(); });
menuConfirm.addEventListener('close', async () => {
    if (menuConfirm.returnValue !== 'confirm') return;
    menuButton.disabled = true;
    try { await window.warehouseMenu.open(); }
    catch (error) { document.getElementById('menuReturnError').textContent = error.message; }
    finally { menuButton.disabled = false; }
});
