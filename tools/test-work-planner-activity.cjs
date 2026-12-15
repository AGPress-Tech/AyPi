const assert=require('assert/strict');
const {projectUpdateCounts,monthlyUpdates}=require('../dist-ts/modules/work-planner/activity');
const events=[
 {id:'1',projectId:'aypi-git',kind:'git',at:'2026-01-31T23:30:00Z'}, // February in Rome
 {id:'2',projectId:'aypi-git',kind:'update',at:'2026-04-01T10:00:00Z'},
 {id:'3',projectId:'other',kind:'edit',at:'2026-02-01T10:00:00Z'},
 {id:'4',projectId:'other',kind:'import',at:'2026-03-01T10:00:00Z'},
 {id:'5',projectId:'other',kind:'create',at:'2026-03-01T10:00:00Z'},
];
assert.deepEqual([...projectUpdateCounts(events)],[['aypi-git',2],['other',1]]);
assert.deepEqual(monthlyUpdates(events,new Set(['aypi-git','other'])),{labels:['2026-02','2026-03','2026-04'],series:[[1,0,1],[1,0,0]]});
assert.deepEqual(monthlyUpdates(events,new Set(['aypi-git']),true),{labels:['2026-02','2026-03','2026-04'],series:[[1,0,0],[0,0,1]]});
assert.deepEqual(monthlyUpdates(events,new Set(['other']),true),{labels:[],series:[[],[]]});
assert.deepEqual(monthlyUpdates([],new Set()),{labels:[],series:[[],[]]});
console.log('OK: update counts, exclusion of create/import, project filters, Git/manual split, empty months and Rome boundary.');
