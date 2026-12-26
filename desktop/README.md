# The game to download (Windows)

The same game as the website, in a window of its own. It needs no internet and no browser.

    cd desktop
    npm install        (once)
    npm run build

That makes, in `desktop/out/`:

- `RavisDayOff-windows.zip`: upload this to itch.io as it is, and tick Windows.
- `RavisDayOff-win32-x64/`: the same, unzipped. This folder is what Steam's uploader (SteamPipe) wants,
  with `Ravi's Day Off.exe` as the launch option.

Neither is kept in git. Build again after changing the game, and raise `version` in `package.json`.

Good to know:

- F11 or Alt+Enter switches between fullscreen and a window. It remembers which.
- Saves are in `%APPDATA%/Ravi's Day Off`, not with the website's: a run started on one isn't on the other.
- It isn't signed, so Windows may say "Windows protected your PC" the first time it's opened from itch.io
  (More info, Run anyway). A code-signing certificate stops that. Steam's own launcher doesn't show it.
- It draws with Direct3D 11. If a player's card misbehaves, `--use-angle=vulkan` or `--use-angle=gl`
  after the exe's name (or in Steam's launch options) uses that instead.
- The icon is `icon.ico`. Three others are in `posters/icon2.ts`.
