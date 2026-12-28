---
paths:
  - "quickshell/ii/modules/ii/background/**"
  - "quickshell/ii/services/WallpaperWind.qml"
---
- Settings live under `background.animation` in `~/.config/illogical-impulse/config.json` (not chezmoi-tracked). Preview without changing them: `qs -c ii ipc call wallpaper previewDay 40`, `previewWeather <kind> <secs>` or `previewTree <name> <secs>`.
- Keep the wallpaper moving on battery: the user tried a static one and asked for the animation back. The slowness came from the workspace-switch shift redrawing the whole scene every frame; limit only that shift if it's still slow.
