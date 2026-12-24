// Rank tables transcribed from https://dbdranked.net/ranks (site version 1.3.5).
// Every outcome is a range; the site rolls a random whole number inside it.

const RANKS = [
  { id: 'iron', label: 'Iron' },
  { id: 'bronze', label: 'Bronze' },
  { id: 'silver', label: 'Silver' },
  { id: 'gold', label: 'Gold' },
  { id: 'platinum', label: 'Platinum' },
  { id: 'emerald', label: 'Emerald' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'master', label: 'Master' },
  { id: 'grandmaster', label: 'Grandmaster' },
  { id: 'challenger', label: 'Challenger' },
];
const DIVISIONS = ['IV', 'III', 'II', 'I'];
const DIVISION_PP = 100;
const RANK_PP = DIVISION_PP * DIVISIONS.length; // 400
const CHALLENGER_PP = RANK_PP * (RANKS.length - 1); // 3600

// One row per rank (Iron → Challenger); columns are 0, 1, 2, 3, 4 kills.
const KILLER_TIERS = {
  1: [
    '-46-50 -36-40 -6-10 +27-31 +31-35',
    '-49-53 -39-43 -9-13 +26-30 +30-34',
    '-52-56 -42-46 -12-16 +25-29 +29-33',
    '-58-62 -48-52 -18-22 +23-27 +27-31',
    '-66-68 -56-58 -26-28 +19-21 +23-25',
    '-72-74 -62-64 -32-34 +17-19 +21-23',
    '-81-83 -71-73 -41-43 +15-17 +19-21',
    '-87-89 -77-79 -47-49 +13-15 +17-19',
    '-93-95 -83-85 -53-55 +11-13 +15-17',
    '-100-101 -90-91 -60-61 +9-10 +13-14',
  ],
  2: [
    '-36-40 -26-30 -5-9 +28-32 +32-36',
    '-39-43 -29-33 -8-12 +27-31 +31-35',
    '-42-46 -32-36 -11-15 +26-30 +30-34',
    '-48-52 -38-42 -14-18 +24-28 +28-32',
    '-56-58 -46-48 -20-22 +20-22 +24-26',
    '-62-64 -52-54 -26-28 +18-20 +22-24',
    '-71-73 -61-63 -32-34 +16-18 +20-22',
    '-77-79 -67-69 -41-43 +14-16 +18-20',
    '-83-85 -73-75 -47-49 +12-14 +16-18',
    '-90-91 -80-81 -54-55 +10-11 +14-15',
  ],
  3: [
    '-35-39 -24-28 -4-8 +30-34 +34-38',
    '-38-42 -27-31 -7-11 +29-33 +33-37',
    '-42-45 -30-34 -10-14 +28-32 +32-36',
    '-47-51 -35-39 -13-17 +26-30 +30-34',
    '-54-56 -42-44 -21-23 +22-24 +26-28',
    '-59-61 -47-49 -24-26 +20-22 +24-26',
    '-64-66 -52-54 -27-29 +18-20 +22-24',
    '-69-71 -57-59 -30-32 +16-18 +20-22',
    '-74-76 -62-64 -33-35 +14-16 +18-20',
    '-80-81 -68-69 -37-38 +12-13 +16-17',
  ],
  4: [
    '-31-35 -21-25 -3-7 +32-36 +36-40',
    '-34-38 -24-28 -4-8 +31-35 +35-39',
    '-37-41 -27-31 -5-9 +30-34 +34-38',
    '-42-46 -32-36 -8-12 +28-32 +32-36',
    '-49-51 -39-41 -13-15 +24-26 +28-30',
    '-54-56 -44-46 -16-18 +22-24 +26-28',
    '-59-61 -49-51 -19-21 +20-22 +24-26',
    '-64-66 -54-56 -22-24 +18-20 +22-24',
    '-69-71 -59-61 -25-27 +16-18 +20-22',
    '-75-76 -65-66 -29-30 +14-15 +18-19',
  ],
  // The site lists Tier 5 / 1 kill for Iron, Bronze and Silver as "16 - 15",
  // "19 - 18" and "22 - 21" (min above max). They are kept as published and
  // read as the two-value ranges 15-16, 18-19 and 21-22.
  5: [
    '-21-25 -16-15 -1-5 +33-37 +37-41',
    '-24-28 -19-18 -2-6 +32-36 +36-40',
    '-27-31 -22-21 -3-7 +31-35 +35-39',
    '-32-36 -22-26 -6-10 +29-33 +33-37',
    '-39-41 -29-31 -10-12 +25-27 +29-31',
    '-44-46 -34-36 -12-14 +23-25 +27-29',
    '-49-51 -39-41 -14-16 +21-23 +25-27',
    '-54-56 -44-46 -16-18 +19-21 +23-25',
    '-59-61 -49-51 -18-20 +17-19 +21-23',
    '-65-66 -55-56 -21-22 +15-16 +19-20',
  ],
  6: [
    '-16-20 -11-15 -1-3 +34-38 +38-42',
    '-19-23 -14-18 -1-4 +33-37 +37-41',
    '-22-26 -17-21 -2-5 +32-36 +36-40',
    '-27-31 -22-26 -4-7 +30-34 +34-38',
    '-34-36 -29-31 -7-9 +26-28 +30-32',
    '-39-41 -34-36 -9-11 +24-26 +28-30',
    '-44-46 -39-41 -11-13 +22-24 +26-28',
    '-49-51 -44-46 -13-15 +20-22 +24-26',
    '-54-56 -49-51 -15-17 +18-20 +22-24',
    '-60-61 -55-56 -18-19 +16-17 +20-21',
  ],
  7: [
    '-13-17 -6-10 +3-6 +35-39 +39-43',
    '-16-20 -9-13 +2-5 +34-38 +38-42',
    '-19-23 -12-16 +1-4 +33-37 +37-41',
    '-24-28 -17-21 -1-4 +31-35 +32-39',
    '-31-33 -24-26 -4-6 +27-29 +31-33',
    '-34-36 -27-29 -6-8 +25-27 +29-31',
    '-37-39 -30-32 -8-10 +23-25 +27-29',
    '-40-42 -33-35 -10-12 +21-23 +25-27',
    '-43-45 -36-38 -12-14 +19-21 +23-25',
    '-47-48 -40-41 -15-16 +18-19 +21-22',
  ],
  8: [
    '-11-15 -4-8 +6-9 +36-40 +40-44',
    '-14-18 -7-11 +5-8 +35-39 +39-43',
    '-17-21 -10-14 +4-7 +34-38 +38-42',
    '-20-24 -13-17 +2-5 +32-36 +36-40',
    '-25-27 -18-20 -2-4 +28-30 +32-34',
    '-28-30 -21-23 -4-6 +26-28 +30-32',
    '-31-33 -24-26 -6-8 +24-26 +28-30',
    '-34-36 -27-29 -8-10 +22-24 +26-28',
    '-37-39 -30-32 -10-12 +20-22 +24-26',
    '-41-42 -34-35 -13-14 +18-19 +22-23',
  ],
  9: [
    '-6-10 -1-5 +9-12 +37-41 +41-45',
    '-9-13 -4-8 +8-11 +36-40 +40-44',
    '-12-16 -7-11 +7-10 +35-39 +39-43',
    '-15-19 -10-14 +5-8 +33-37 +37-41',
    '-20-22 -15-17 +4-6 +29-31 +33-35',
    '-23-25 -18-20 +2-4 +27-29 +31-33',
    '-26-28 -21-23 -2-4 +25-27 +29-31',
    '-29-31 -24-26 -4-6 +23-25 +27-29',
    '-32-34 -27-29 -6-8 +21-23 +25-27',
    '-36-37 -31-32 -9-10 +19-20 +23-24',
  ],
};

// Solo survivor: escape, death. One row per rank.
const SOLO = [
  '+30-35 -10-15',
  '+29-34 -11-16',
  '+28-33 -12-17',
  '+26-31 -14-19',
  '+22-25 -18-21',
  '+20-23 -20-23',
  '+18-21 -23-26',
  '+16-19 -25-28',
  '+14-17 -27-30',
  '+13-15 -30-32',
];

function parseRow(row) {
  return row.split(' ').map((cell) => {
    const m = /^([+-])(\d+)-(\d+)$/.exec(cell);
    if (!m) throw new Error(`Bad rank table cell: ${cell}`);
    const a = Number(m[2]);
    const b = Number(m[3]);
    return { sign: m[1] === '+' ? 1 : -1, min: Math.min(a, b), max: Math.max(a, b) };
  });
}

const killerTable = {};
for (const [tier, rows] of Object.entries(KILLER_TIERS)) killerTable[tier] = rows.map(parseRow);
const soloTable = SOLO.map(parseRow);

function rankIndex(pp) {
  return Math.min(RANKS.length - 1, Math.floor(Math.max(0, pp) / RANK_PP));
}

function rankInfo(pp) {
  pp = Math.max(0, Math.floor(pp));
  const index = rankIndex(pp);
  const rank = RANKS[index];
  if (rank.id === 'challenger') {
    return { id: rank.id, label: rank.label, division: null, name: rank.label, divisionPp: pp - CHALLENGER_PP, totalPp: pp };
  }
  const division = DIVISIONS[Math.floor((pp % RANK_PP) / DIVISION_PP)];
  return { id: rank.id, label: rank.label, division, name: `${rank.label} ${division}`, divisionPp: pp % DIVISION_PP, totalPp: pp };
}

// Position on the ladder counted in divisions; used to detect promotions.
function ladderStep(pp) {
  return Math.min(Math.floor(Math.max(0, pp) / DIVISION_PP), CHALLENGER_PP / DIVISION_PP);
}

function killerRange(tier, pp, kills) {
  const table = killerTable[tier];
  if (!table) throw new Error(`Unknown killer tier: ${tier}`);
  if (!Number.isInteger(kills) || kills < 0 || kills > 4) throw new Error(`Kills must be 0-4, got ${kills}`);
  return table[rankIndex(pp)][kills];
}

function killerRanges(tier, pp) {
  return [0, 1, 2, 3, 4].map((k) => killerRange(tier, pp, k));
}

function soloRanges(pp) {
  const [escape, death] = soloTable[rankIndex(pp)];
  return { escape, death };
}

function roll(range, random = Math.random) {
  const amount = range.min + Math.floor(random() * (range.max - range.min + 1));
  return range.sign * amount;
}

function formatRange(range) {
  const s = range.sign > 0 ? '+' : '−';
  return range.min === range.max ? `${s}${range.min}` : `${s}${range.min}–${range.max}`;
}

module.exports = {
  RANKS,
  TIERS: Object.keys(KILLER_TIERS).map(Number),
  rankInfo,
  ladderStep,
  killerRange,
  killerRanges,
  soloRanges,
  roll,
  formatRange,
};
