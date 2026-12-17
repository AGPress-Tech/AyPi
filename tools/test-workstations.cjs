const assert = require('node:assert/strict');
const { stationCatalog, defaultStationConfig, validateStationConfig, stationAccess } = require('../dist-ts/modules/workstations-model');
assert.equal(new Set(stationCatalog.map(e => e.id)).size, stationCatalog.length);
const config = defaultStationConfig(), rules = config.profiles[0].rules;
for (const entry of stationCatalog) assert.equal(stationAccess(config, entry.id), entry.retired ? 'hidden' : 'accessible');
for (const id of ['customer-prices', 'customer-commitments', 'manager']) {
    rules[id] = 'accessible';
    assert.equal(stationAccess(config, id), 'hidden', 'Archived analyses cannot be reactivated by legacy station rules');
}
assert.deepEqual(validateStationConfig(config), config, 'Keep legacy station profiles importable');
rules['section:analisi'] = 'hidden';
assert.equal(stationAccess(config, 'article-orders'), 'accessible', 'Unassigned PCs have all modules ON regardless of stored profiles');
config.activeId = 'default';
rules['section:analisi'] = 'blocked';
assert.equal(stationAccess(config, 'article-orders'), 'blocked');
rules['commercial-analysis-open'] = 'hidden';
assert.equal(stationAccess(config, 'article-orders'), 'hidden');
rules['section:analisi'] = 'accessible';
assert.equal(stationAccess(config, 'article-orders'), 'hidden');
rules['commercial-analysis-open'] = 'accessible';
rules['article-orders'] = 'blocked';
assert.equal(stationAccess(config, 'article-orders'), 'blocked');
assert.equal(stationAccess(config, 'article-offers'), 'accessible');
assert.deepEqual(validateStationConfig(config), config);
assert.equal(validateStationConfig({ ...config, activeId: '' }).activeId, '');
assert.throws(() => validateStationConfig({ ...config, activeId: 'absent' }));
assert.throws(() => validateStationConfig({ ...config, profiles: [] }));
assert.throws(() => validateStationConfig({ ...config, profiles: [...config.profiles, { ...config.profiles[0], id: 'second' }] }));
assert.throws(() => validateStationConfig({ ...config, profiles: [{ ...config.profiles[0], rules: { 'article-orders': 'wrong' } }] }));
assert.throws(() => validateStationConfig({ ...config, profiles: [{ ...config.profiles[0], rules: { unknown: 'hidden' } }] }));
console.log(`Postazioni: ${stationCatalog.length} sezioni e moduli, ereditarietà e validazione OK.`);

const { resolveStationProfileId } = require('../dist-ts/modules/workstations-model');
const defaults = { version: 1, activeId: '', profiles: [
    { id: 'floor-id', name: 'Reparto', rules: { 'article-orders': 'hidden' } },
    { id: 'office-id', name: 'Ufficio', rules: {} },
] };
assert.equal(resolveStationProfileId(defaults), 'floor-id');
assert.equal(stationAccess(defaults, 'article-orders'), 'hidden');
assert.equal(resolveStationProfileId({ ...defaults, activeId: 'office-id' }), 'office-id');
assert.equal(stationAccess({ ...defaults, activeId: 'office-id' }, 'article-orders'), 'accessible');
assert.equal(resolveStationProfileId({ ...defaults, profiles: [{ id: 'custom-id', name: '  REPARTO  ', rules: {} }] }), 'custom-id');
assert.equal(resolveStationProfileId(defaultStationConfig()), '', 'Do not invent missing shared profiles');
console.log('OK: default Reparto con ID del catalogo, regole applicate e assegnazioni esplicite preservate.');
