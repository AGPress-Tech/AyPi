const assert = require('node:assert/strict');
const snapshots = require('../dist-ts/scripts/warehouse-inventory/snapshots');

const movement = {
    id: 'm1', actor: {role:'employee', department:'fixture'},
    stagingUnitsBefore: [{id:'s',tags:['stage'],originalLocations:['A1a']}],
    requests: [{article:'0001',sourceIds:['s']}],
    lines: [{article:'0001',locations:['A1a']}],
    operationalSteps: [{from:['A1a'],to:['A2a'],units:[{id:'s',pieceCount:3}]}],
    beforeState: [{id:'s',tags:['before'],pieceCount:3}],
    afterState: [{id:'s',tags:['after'],pieceCount:3}],
    changes: {
        loaded: [{from:[],to:['A2a']}], unloaded: [{from:['A1a'],to:[]}],
        shifted: [{from:['A1a'],to:['A2a']}], adjusted:[{pieceCount:3}],
    },
    customField: 'preserved',
};
const original = structuredClone(movement);
const copy = snapshots.cloneWarehouseMovement(movement);
assert.deepEqual(copy, movement, 'Cloning must preserve fields and values');
copy.actor.department = 'changed';
copy.stagingUnitsBefore[0].tags.push('changed');
copy.stagingUnitsBefore[0].originalLocations.push('B1a');
copy.requests[0].sourceIds.push('changed');
copy.lines[0].locations.push('B1a');
copy.operationalSteps[0].from.push('B1a');
copy.operationalSteps[0].to.push('B2a');
copy.operationalSteps[0].units[0].pieceCount = 100;
copy.beforeState[0].tags.push('changed');
copy.afterState[0].tags.push('changed');
for (const key of ['loaded','unloaded','shifted']) {
    copy.changes[key][0].from.push('changed');
    copy.changes[key][0].to.push('changed');
}
copy.changes.adjusted[0].pieceCount = 100;
assert.deepEqual(movement, original, 'Editing a copied movement must not mutate history');
const empty = snapshots.cloneWarehouseMovement({id:'legacy'});
assert.equal(empty.actor, null);
assert.equal(empty.changes, null);
for (const key of ['stagingUnitsBefore','requests','lines','operationalSteps','beforeState','afterState'])
    assert.deepEqual(empty[key], [], `Absent ${key} defaults to an empty list`);
assert.deepEqual(snapshots.cloneUnloadZoneUnits(), []);
assert.deepEqual(snapshots.cloneWarehouseRows(null), []);
assert.deepEqual(snapshots.cloneMovementRequests(undefined), []);
assert.deepEqual(snapshots.cloneUnloadZoneUnits([{id:'s'}]), [{id:'s',tags:[],originalLocations:[]}]);
console.log('OK: warehouse snapshot value preservation, independent mutable fields and legacy defaults.');
