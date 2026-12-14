const assert = require('node:assert/strict');
const { formatAnalysisNumber: format } = require('../dist-ts/modules/analysis-number');
// Floating point residues reported in Giacenze, short decimals and negative values.
for (const [value, expected] of [
 [40.694999999999936, '40,695'], [0.376, '0,376'], [567.1659999999999, '567,166'],
 [0.024999999999636202, '0,025'], [-0.003999999999054126, '-0,004'],
 [-0.019999999999868123, '-0,02'], [21.407, '21,407'], [16.71, '16,71'],
 [130.132, '130,132'], [0.34, '0,34'], [159.03, '159,03'], [2.5, '2,5'],
 [-0.00001, '0'], [0, '0'], [1000000.123456, '1.000.000,123'],
]) assert.equal(format(value), expected);
assert.equal(format(2.586, 2), '2,59', 'Existing tighter display limits remain valid');
assert.equal(format(2.5, 6), '2,5', 'Callers cannot exceed the shared maximum or add trailing zeros');
console.log('OK: reported stock values, binary residues, short decimals, negatives, zero and shared precision ceiling.');
