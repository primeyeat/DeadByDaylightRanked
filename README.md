# DBD Ranked Tracker · Windows x64

Download the Windows ZIP from [Releases](https://github.com/primeyeat/DeadByDaylightRanked/releases) and extract the entire folder before launching. The source archives are for development.

Open **DBD Ranked Tracker.exe** in the release folder. Keep its neighboring files and folders together. No terminal is required. Minimize to hide the panel, then double-click the tray icon to bring it back. Closing the panel quits the tracker. Windows sign-in startup is optional under **Settings**.

## First match

1. Choose a killer profile on **Match**. If an old count is waiting for review, choose **Discard** to start fresh without changing your PP. Choose **Resume count** to continue that match or **Finish** to score it.
2. Add each new killer once with its [DBDRanked tier](https://dbdranked.net/ranks?mode=killer). The profile name should match the lobby title. Add an alternate name under **Edit this profile** for localized text. Solo survivor scoring stays manual.
3. Play on the primary display in borderless or windowed mode. When a killer profile is selected, the app checks whether a foreground process name starts with DeadByDaylight. It reads the primary screen while the game is focused. Leave the game-only option on unless you intend to scan other applications too.
4. Two matching lobby readings select a saved profile and its tier. A repeated survivor name column or stable death icons start a trial. The app looks for the supplied Mori and sacrifice icons on the left. After two positive result readings, the app scores once. It waits for the old HUD to clear before counting again. Keep the results visible for a few seconds. The match stays open if results are missed.
5. Check the first few trials against the scoreboard. Text recognition depends on the Windows OCR language, HUD size, contrast, game language and screen layout. The built-in rules recognize a selection of English and German headings. The app keeps the active killer if it cannot identify another saved profile. Verify the name in the overlay. It cannot infer an unknown killer's tier.

## Corrections and calibration

- **Ctrl+Shift+↑ / ↓** adjusts and locks the count. Select **Resume count** to let recognition increase it again. A locked count can still be scored automatically.
- **Ctrl+Shift+Enter** scores the active killer match manually. For a missed start, use **Start match** or select the correct count. **Discard** closes a trial without scoring.
- **Ctrl+Shift+Backspace** undoes the active profile's most recent result. Undo immediately after finishing reopens the count for manual review. Finish it again or discard it.
- **Ctrl+Shift+F8** toggles move mode. Drag the card and press again to lock. **Ctrl+Shift+H** toggles visibility. Size, opacity and placement controls are under **Settings**.
- **Ctrl+Shift+F9** captures the primary display. In **Detection**, choose the sample type, draw a tight box around a stable label or icon and save. HUD, results and killer samples are matched in place. Death icons are searched vertically. Avoid selecting usernames or changing numbers. Retake samples after resizing. Use **Find survivor list again** to clear the saved icon position.
- If the system text recognizer is missing, use saved visual samples or the manual controls. The detector never needs game memory, credentials or a network service. Screen analysis runs locally. Calibration screenshots are temporarily accessible to local programs through the loopback server for five minutes. Saved sample crops persist in detector.json.

## Progress and statistics

**Statistics** shows each profile's complete history, PP graph and streaks. Today starts at local midnight. The seven-day view includes today and six previous calendar days. Best killer uses win rate, then games played and net PP to break ties. Session PP is for the current profile since the tracker started.

Scores are local estimates using the project's existing [DBDRanked ranges](https://dbdranked.net/ranks). Each result rolls a fresh value within the selected range. There is a zero PP floor. Challenger uses the published base range. No passive rewards, website synchronization or official leaderboard submissions are included.

OBS can use [the overlay](http://127.0.0.1:4573/overlay) while the app runs. Settings shows the browser source dimensions for the chosen scale.

The current data folder is `%APPDATA%\DBD Ranked Tracker\data`. The app imports the original project save on first run from the project build location and leaves the original intact. Up to 50 progress snapshots are retained on launch, before scoring and before undoing, editing or deleting a profile. Use **Settings → Open backups**. To restore, quit the app, keep a copy of the current state.json, and copy a chosen backup into the parent data folder as state.json.

## Development

Use Node.js 24 and Windows x64. Run `npm ci`, `npm run native`, then `npm start`. The build script compiles the helper with the Windows .NET Framework compiler and WinRT metadata. `npm run build` creates the application in `dist/DBD Ranked Tracker`. Keep personal data outside the build folder.

- `npm test` exercises scoring, statistics, icons and match transitions with isolated temporary saves.
- `npm run test:desktop` exercises Electron rendering, local Windows OCR and detector logic with synthetic scenes.
- The packaged executable accepts `--check-install` for a temporary startup, migration, resize and backup check. It exits automatically.
- Live matches still need field verification, especially for HUD and results recognition.
