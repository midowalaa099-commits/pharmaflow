# PharmaFlow for Windows

An offline edition of PharmaFlow for one pharmacy on one computer. It runs on Windows 7 SP1 and later, needs no internet or server, and keeps its data on the computer's own disk. It shares no code or data with the online demo in `apps/`.

- [Arabic guide for the pharmacy](docs/دليل-الصيدلية.md): installing, the barcode scanner, backups, printers, updating

## Develop

```bash
npm install      # also fetches Electron and the SQLite build made for it
npm start        # build and open
npm test         # stock, money and permission rules, backup and restore
npm run e2e      # drives the real program through a working day
npm run dist     # release/PharmaFlow-Setup-<version>.exe, 32 and 64-bit in one file
```

`PHARMAFLOW_DATA=/some/folder npm start` uses another data folder.

## Do not upgrade these without testing on Windows 7

| Package | Why it is pinned |
|---|---|
| `electron` 22 | The last version that runs on Windows 7. It gets no more security fixes, so the program never loads anything from the internet. |
| `better-sqlite3` 9.6.0 | The last line with ready-made 32 and 64-bit Windows builds for Electron 22. |

The main process must stay within Node 16, and the screens within Chrome 108 (`scripts/build.mjs`).

## How it fits together

- `src/main`: the database and every rule. Each call is one transaction and checks the user's permission there, not in the screens.
- `src/ui`: React screens. They only talk to `window.bridge`.
- `src/shared`: units, money, barcodes and permissions used by both.

Money is whole piasters and stock is whole tablets, so nothing is ever rounded twice. Stock is sold by nearest expiry, and every change is added to `movements`, which is never edited.

To change the database, add a migration at the end of the list in `src/main/db.ts` and never edit an old one. A copy of the data is saved before any migration runs.

## Data on the pharmacy's computer

`%APPDATA%\PharmaFlow`: `pharmaflow.db`, `backups\` (one per day, the last 60) and `errors.log`. Uninstalling leaves it in place.
