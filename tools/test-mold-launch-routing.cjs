const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aypi-mold-launch-'));
app.setPath('userData', dir);
app.commandLine.appendSwitch('disable-gpu');
const profiles = [{ id: 'reparto-fixture', name: 'Reparto', rules: { 'moduli.openDDT': 'hidden' } }, { id: 'default', name: 'Standard', rules: {} }, { id: 'office', name: 'Ufficio', rules: {} }, { id: 'dev-fixture', name: 'Dev', rules: {} }, { id: 'almost', name: 'Dev test', rules: {} }];
fs.writeFileSync(path.join(dir, 'workstations.json'), JSON.stringify({ version: 1, activeId: '', profiles }));
const opened = [], legacy = 'fixture-stampi.xlsm';
require('../dist-ts/modules/file-manager/address-book').getAddressEntry = key => { assert.equal(key, 'moduli.openModuloStampi'); return { path: legacy }; };
require('../dist-ts/modules/file-manager/network-files').openNetworkFile = (_main, file) => opened.push(file);
require('../dist-ts/modules/file-manager/backend-client').requestAypiBackend = async () => ({ items: [], token: '', groups: {} });
app.whenReady().then(async () => {
    const timer = setTimeout(() => app.exit(1), 30000);
    try {
        const main = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false } });
        await main.loadURL('about:blank');
        const stations = require('../dist-ts/modules/workstations');
        stations.registerWorkstations(main, () => true);
        assert.equal(stations.currentStationProfileId(), 'reparto-fixture', 'Existing unassigned PCs migrate to Reparto');
        const controller = require('../dist-ts/modules/mold-management/ipc').registerMoldManagementIpc(main, () => '');
        const invoke = (channel, payload) => main.webContents.executeJavaScript(`require('electron').ipcRenderer.invoke(${JSON.stringify(channel)},${JSON.stringify(payload)})`);
        const handlers = {};
        require('../dist-ts/modules/file-manager/file-navigation-ipc').registerFileNavigationIpc({ ipcMain: { on: (name, fn) => handlers[name] = fn, handle() {} }, dialog: {}, shell: {}, browserWindow: BrowserWindow, mainWindow: main, addressBook: { load() {}, get() { throw Error('Must use the common mold launcher'); } }, openMoldManagement: () => controller.open() });
        for (const id of ['', 'default', 'office', 'almost']) {
            assert.equal((await invoke('workstations-select', { id })).ok, true);
            assert.equal(stations.isDevStation(), false);
            if (!id) {
                assert.equal(stations.currentStationProfileId(), 'reparto-fixture');
                assert.equal(stations.canAccessStationEntry('moduli.openDDT'), false);
                assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'workstations.json'), 'utf8')).activeId, 'reparto-fixture');
            }
            assert.equal(await controller.open(), main);
            await handlers['open-address']({}, { key: 'moduli.openModuloStampi' });
            assert.equal((await invoke('mold-management-open')).ok, true);
            assert.equal(BrowserWindow.getAllWindows().length, 1);
        }
        assert.equal(opened.length, 12);
        assert(opened.every(file => file === legacy));
        assert.equal((await invoke('workstations-select', { id: 'dev-fixture' })).ok, true);
        assert.equal(stations.isDevStation(), true);
        for (const theme of ['standard', 'bluearchive']) {
            await main.loadURL('about:blank?theme=' + theme);
            const native = await controller.open();
            assert.notEqual(native, main);
            assert(native.webContents.getURL().includes('mold-management.html'));
            assert(native.webContents.getURL().includes('theme=' + theme));
            assert.equal(await controller.open(), native, 'Reuse the native window');
            assert.equal((await invoke('mold-management-open')).ok, true);
            native.destroy();
        }
        assert.equal(opened.length, 12, 'Dev must never launch Excel');
        assert.equal((await invoke('workstations-select', { id: 'office' })).ok, true);
        assert.equal(await controller.open(), main);
        assert.equal(opened.length, 13, 'Switching away from Dev restores Excel');
        main.destroy(); clearTimeout(timer);
        console.log('OK: Gestione Stampi Excel fuori Dev, AyPi solo Dev, profilo non assegnato, nome simile, home/IPC/factory, riuso, cambio postazione e due temi. Aperture file simulate, nessun accesso Excel reale.');
        app.exit(0);
    } catch (error) { console.error(error); app.exit(1); }
});
