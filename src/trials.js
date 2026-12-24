// Raw text stays in memory for one frame. Only phase, profile id and icon
// types are passed on to the ledger.
function clean(s) {
  return s
    .toUpperCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Z0-9]/g, '');
}
const shortName = (s) => clean(s.replace(/^(the|der|die|das)\s+/i, ''));
function classify(lines, width, height, profiles) {
  const title = lines.filter((l) => l.y < height * 0.56 && l.x < width * 0.8 && l.h > height * 0.012);
  // Avoid treating player names like "Scoreboard" in the HUD as results.
  const text = title
    .filter((l) => l.y < height * 0.22 || l.h >= height * 0.022 || l.x > width * 0.21)
    .map((l) => clean(l.text))
    .join(' ');
  const flat = text.replaceAll(' ', '');
  const end =
    /MATCHRESULT|MATCHSCOREBOARD|SCOREBOARD|MERCILESSKILLER|RUTHLESSKILLER|BRUTALKILLER|ENTITYDISPLEASED|ENTITYHUNGERS|MATCHERGEBNIS|SPIELERGEBNIS|PUNKTETAFEL|GNADENLOSERKILLER|SKRUPELLOSERKILLER|BRUTALERKILLER|ENTITATISTUNZUFRIEDEN|ENDSPIELPUNKTE/.test(
      flat,
    );
  const lobby = lines.some((l) =>
    /^(READY|UNREADY|BEREIT|NICHTBEREIT|LOADOUT|AUSRUSTUNG|KILLERS|CUSTOMIZE|ANPASSEN)$/.test(clean(l.text)),
  );
  // Player names form a vertical column with consistent row spacing.
  const names = lines
    .filter(
      (l) =>
        l.x < width * 0.21 &&
        l.y > height * 0.23 &&
        l.y < height * 0.86 &&
        l.h >= height * 0.008 &&
        l.h < height * 0.034 &&
        clean(l.text).length >= 2,
    )
    .sort((a, b) => a.y - b.y);
  const hud = names.some((a, i) =>
    names.slice(i + 1).some((b) => {
      const d = b.y - a.y;
      return (
        d > height * 0.048 &&
        d < height * 0.155 &&
        Math.abs(b.x - a.x) < width * 0.025 &&
        names.some((c) => Math.abs(c.x - a.x) < width * 0.025 && Math.abs(c.y - b.y - d) < d * 0.22)
      );
    }),
  );
  const candidates = profiles.filter(
    (p) =>
      p.mode === 'killer' &&
      title.some((l) => {
        if (l.x > width * 0.55 || (!lobby && l.y > height * 0.23 && l.h < height * 0.022)) return false;
        const label = clean(l.text)
          .replace(/^(PLAYAS|SPIELENALS|KILLER|LEVEL[0-9]+)/, '')
          .replace(/(LEVEL|PRESTIGE|STUFE)?[0-9]+$/, '');
        return [p.name, p.alias].filter(Boolean).some((value) => {
          const plain = shortName(value);
          return (
            label === clean(value) ||
            (plain.length >= 3 &&
              [plain, 'THE' + plain, 'DER' + plain, 'DIE' + plain, 'DAS' + plain].includes(label))
          );
        });
      }),
  );
  const profile = candidates.length === 1 ? candidates[0].id : null;
  return { end, lobby, hud: hud && !lobby && !profile && !end, profile };
}

class TrialObserver {
  constructor(server) {
    this.server = server;
  }
  reset(id) {
    this.id = id;
    this.previous = null;
    this.cleared = false;
  }
  observe(v, frame, config) {
    const { actions } = this.server;
    const { trial } = v;
    if (this.server.view().trial.id !== trial.id) return 'Match changed';
    if (this.id !== trial.id) this.reset(trial.id);
    const prev = this.previous;
    this.previous = frame;
    const { profile, end, lobby, hud, kinds } = frame;
    const live = trial.phase === 'live';
    if (trial.review)
      return trial.recovered
        ? 'Pending count · select Resume, Finish or Discard'
        : 'Review the result and finish manually';
    if (!live && !kinds.length && !hud && prev && !prev.kinds.length && !prev.hud) this.cleared = true;
    if (end) {
      if (live && config.autoMatch && prev?.end) {
        actions.finish({ trialId: trial.id }, true);
        return 'Result saved';
      }
      return live ? (!config.autoMatch ? 'Finish manually' : 'Confirming result') : 'Results screen';
    }
    if (
      !live &&
      config.autoProfile &&
      profile &&
      prev?.profile === profile &&
      !prev.end &&
      profile !== v.active.id
    ) {
      actions.select(profile);
      return 'Profile recognized';
    }
    if (lobby || (!live && profile)) return live ? 'Lobby detected · review pending match' : 'Lobby';
    if (!prev || prev.end || prev.lobby) return 'Checking screen';
    if (!live && trial.phase === 'finished' && !this.cleared) return 'Waiting for the previous HUD to clear';
    // Match identical icons in two frames, even if a second kill just appeared.
    const pool = [...prev.kinds];
    const stable = kinds.filter((kind) => {
      const i = pool.indexOf(kind);
      if (i < 0) return false;
      pool.splice(i, 1);
      return true;
    });
    let current = trial;
    if (!live && (stable.length || (config.autoMatch && hud && prev.hud))) current = actions.begin().trial;
    if (current.phase !== 'live') return 'Watching for trial';
    if (current.override) return 'Manual kill count locked';
    if (stable.length) actions.detected(current.id, stable);
    return 'Watching survivor list';
  }
}
module.exports = { classify, TrialObserver };
