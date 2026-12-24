function summarize(rows) {
  const wins = rows.filter((m) => m.win).length;
  const killers = rows.filter((m) => Number.isInteger(m.kills));
  let run = 0,
    bestWin = 0,
    bestLoss = 0;
  for (const m of rows) {
    run = m.win ? Math.max(run, 0) + 1 : Math.min(run, 0) - 1;
    bestWin = Math.max(run, bestWin);
    bestLoss = Math.max(-run, bestLoss);
  }
  return {
    games: rows.length,
    wins,
    losses: rows.length - wins,
    run,
    bestWin,
    bestLoss,
    net: rows.reduce((s, m) => s + m.delta, 0),
    avg: killers.length ? killers.reduce((s, m) => s + m.kills, 0) / killers.length : null,
    four: killers.length ? killers.filter((m) => m.kills === 4).length / killers.length : null,
  };
}

function report(profiles, id, range, now = Date.now()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (range === 'week') start.setDate(start.getDate() - 6);
  const since = ['day', 'week'].includes(range) ? +start : 0;
  const all = profiles.map((p) => {
    const rows = p.history.filter((m) => m.ts >= since);
    return { id: p.id, name: p.name, mode: p.mode, rows, ...summarize(rows) };
  });
  const selected = all.find((p) => p.id === id) || all[0];
  const best = all
    .filter((p) => p.mode === 'killer' && p.games)
    .sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games || b.net - a.net)[0];
  return { ...selected, leader: best ? { name: best.name, wins: best.wins, games: best.games } : null };
}
module.exports = { summarize, report };
