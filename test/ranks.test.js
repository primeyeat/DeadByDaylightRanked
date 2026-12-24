const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/ranks');

test('rank and division from total PP', () => {
  assert.equal(R.rankInfo(0).name, 'Iron IV');
  assert.equal(R.rankInfo(399).name, 'Iron I');
  assert.equal(R.rankInfo(399).divisionPp, 99);
  assert.equal(R.rankInfo(400).name, 'Bronze IV');
  assert.equal(R.rankInfo(1457).name, 'Gold II');
  assert.equal(R.rankInfo(1457).divisionPp, 57);
  assert.equal(R.rankInfo(3599).name, 'Grandmaster I');
  assert.equal(R.rankInfo(3600).name, 'Challenger');
  assert.equal(R.rankInfo(4269).divisionPp, 669);
});

test('killer ranges match the published table', () => {
  assert.deepEqual(R.killerRanges(1, 0).map(R.formatRange), ['−46–50', '−36–40', '−6–10', '+27–31', '+31–35']);
  assert.deepEqual(R.killerRange(9, 3600, 4), { sign: 1, min: 23, max: 24 });
  assert.deepEqual(R.killerRange(7, 1300, 2), { sign: -1, min: 1, max: 4 });
  assert.deepEqual(R.killerRange(7, 900, 2), { sign: 1, min: 1, max: 4 });
  assert.deepEqual(R.killerRange(3, 2450, 0), { sign: -1, min: 64, max: 66 });
});

test('every tier has 10 ranks of 5 outcomes, gains never shrink with more kills', () => {
  for (const tier of R.TIERS) {
    for (let rank = 0; rank < 10; rank++) {
      const ranges = R.killerRanges(tier, rank * 400);
      assert.equal(ranges.length, 5);
      const mid = ranges.map((r) => (r.sign * (r.min + r.max)) / 2);
      for (let k = 1; k < 5; k++) assert.ok(mid[k] > mid[k - 1], `tier ${tier} rank ${rank} kills ${k}`);
    }
  }
});

test('rolls stay inside the range at both ends', () => {
  const range = R.killerRange(1, 0, 4); // +31-35
  assert.equal(R.roll(range, () => 0), 31);
  assert.equal(R.roll(range, () => 0.999999), 35);
  const loss = R.killerRange(1, 0, 0); // -46-50
  assert.equal(R.roll(loss, () => 0), -46);
  assert.equal(R.roll(loss, () => 0.999999), -50);
});

test('solo ranges', () => {
  assert.equal(R.formatRange(R.soloRanges(0).escape), '+30–35');
  assert.equal(R.formatRange(R.soloRanges(3700).death), '−30–32');
});
