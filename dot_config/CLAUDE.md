# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

This is a personal dotfiles setup for an Arch Linux / Lenovo Legion 5 Pro machine, managed with [chezmoi](https://chezmoi.io). The source of truth lives at `~/.local/share/chezmoi/` (branch: `Legion-5-Pro`), not in `~/.config` directly.

## Key Commands

```bash
# Apply a specific config change from source to home
chezmoi apply

# Re-add a modified config back into the chezmoi source
chezmoi re-add ~/.config/<path/to/file>

# Sync changes to GitHub (pulls, commits, pushes)
~/.local/bin/dotfiles-sync.sh

# Check status of managed files
chezmoi status

# Edit a managed file (opens in $EDITOR and applies on save)
chezmoi edit ~/.config/<path/to/file>
```

- The Bash tool runs bash, not fish. Wrap fish-only syntax (`for`, `set`, `string split`) in `fish -c '...'`.
- Install packages with `sudo pacman -Syu --needed <pkgs>`, never `pacman -S` alone: a stale package list makes pacman request files mirrors already removed (404s).
- After a Qt update, rebuild the pinned quickshell (`illogical-impulse-quickshell-git`, commit 4f508be) or it may crash: `cd ~/.cache/dots-hyprland/sdata/dist-arch/illogical-impulse-quickshell-git; makepkg -sif --noconfirm`. `quickshell-check.hook` prints the Qt mismatch warning.
- After editing `~/.local/bin/pi-image-backup`, rerun `sudo install -m755 ~/.local/bin/pi-image-backup /usr/local/bin/`: the weekly timer runs the root-owned copy.
- Anything needing sudo or another interactive password/2FA prompt (e.g. `protonvpn signin`): the agent can't enter a password, so ask the user to run it with `!`.

## Architecture

- **Source directory**: `~/.local/share/chezmoi/dot_config/` maps to `~/.config/`
- **Auto-sync**: A systemd user timer (`dotfiles-sync.timer`) runs `dotfiles-sync.sh` hourly, which re-adds modified files, pulls remote, commits, and pushes to `origin Legion-5-Pro`
- **chezmoi config**: `~/.config/chezmoi/chezmoi.toml` — `autoAdd = true`, `autoCommit = true`, `autoPush = false`

## Stack

- **WM**: Hyprland (Wayland) — config in `hypr/`
- **Shell**: Fish — config in `fish/`
- **Bar/UI**: Quickshell (QML) — `quickshell/ii/` (main panel), `quickshell/waffle/` (alt panel)
- **Theme**: Matugen (Material You) — generates colors for GTK, Hyprland, Fuzzel, KDE
- **Terminal**: Kitty (foot is not installed; use kitty for new terminal windows)
- **Browser**: Zen, profile `~/.zen/7f4f45n5.Default (release)/`. Theme = `chrome/userChrome.css`, `chrome/userContent.css` and `user.js` (chezmoi-tracked), read only at startup, so fully restart Zen before judging a change. Don't track `zen-themes.json`, `chrome/zen-themes.css` or mod folders: Zen auto-updates them, which makes hourly commit noise.
- **Wallpapers**: `~/random.random()/wp/` (literal folder name with parentheses, so quote the path); switched by `quickshell/ii/scripts/colors/switchwall.sh`
- **Lock screen**: Quickshell's lock, triggered with `hyprctl dispatch 'hl.dsp.global("quickshell:lock")'`; `hyprlock` is the fallback if it dies
- **Prompt**: Starship

## Editing Workflow

When editing configs directly in `~/.config/`, run `chezmoi re-add <file>` afterward to sync back to the source. The auto-sync timer will handle git push, or run `dotfiles-sync.sh` manually.

## Local LLM (Gemma 4 via Ollama)

- Hardware: RTX 3070 Ti Laptop (8GB VRAM) + 30GB RAM — see `whichllm` (`uvx whichllm@latest`) for live hardware-fit rankings
- Model: `gemma4:26b-a4b-it-q4_K_M` (MoE, ~4B active params, partial VRAM/RAM offload) pulled via `ollama pull gemma4:26b-a4b-it-q4_K_M`
- Requires Ollama ≥ 0.32 (function calling support) — installed at `/usr/local/bin/ollama`, `ollama.service` is an enabled system unit and starts automatically at boot
- Wired into the quickshell AI sidebar (`Super, A`) as an `extraModels` entry in `~/.config/illogical-impulse/config.json`, served through Ollama's OpenAI-compatible endpoint `http://localhost:11434/v1/chat/completions`
- Set as the default sidebar model via `ai.model` in `~/.local/state/quickshell/states.json` (runtime state, not chezmoi-managed) — the model ID there is the sanitized form of the model name (`:` → `_`), e.g. `gemma4_26b-a4b-it-q4_K_M`
- Bar icon feedback: `~/.config/quickshell/ii/services/Ai.qml` exposes `isGenerating` (aliased to the request `Process.running`); `~/.config/quickshell/ii/modules/ii/bar/LeftSidebarButton.qml` uses `Ai.isGenerating && Ai.currentModelId.startsWith("gemma")` to pulse the top-left icon size/color (blue `#4FC3F7`) and give it a stop-start spin while a Gemma response is generating
- Ollama auto-unloads idle models after 5 min (`--keepalive` to override); avoid loading it when other GPU/RAM-heavy work is running to prevent swap thrashing

## Rice Design Rules

The rice is **monochrome: the UI is black & white; color comes only from content or errors.** Check every visual change against this.

- **Allowed color**: content-derived accents (muser album-art accent via `cava-colors.py`, wallpaper/media itself), matugen accent roles derived from the current wallpaper (permanent; accents only, panels stay `#0f0f0f`/black), and error/destructive states (red `#ff5555`). Nothing else gets hue.
- **Hierarchy by brightness, not hue**: most important = white, secondary = mid-grey `#8a8a8a`, tertiary = dark `#262626`. Use exact hex values, never named colors (`green`, `cyan`) that resolve through a terminal palette.
- **Single source of truth per surface**: hardcoded B&W overrides win; matugen must not also generate for that surface (e.g. `enableQtApps: false` in `illogical-impulse/config.json` because Qt uses the hand-made `~/.local/share/color-schemes/BlackWhite.colors`).
- **Consistency checklist** when touching theming: GTK3/4 (`adw-gtk3-dark` + B&W `gtk.css`), Qt/KDE (`BlackWhite` scheme in `kdeglobals`), Hyprland borders (`hypr/custom/general.lua`), Fuzzel, Starship, cursor (Bibata-Modern-Classic 24 via `XCURSOR_*` in `hypr/custom/env.lua` + `~/.icons/default`), icons (Tela-circle-black), Yazi (`yazi/theme.toml`).
- **Readability over effects**: windows stay opaque (`hypr/custom/general.lua`); focus is shown by `dim_inactive`, not transparency.
- **Shape & motion**: rounding 18 / `rounding_power 2.4`, Material 3 expressive curves, exits faster than entrances. Keep new surfaces in line.
- **Kitty is out of scope** for theme changes unless explicitly asked.

## Known Issues & Fixes

### External monitor shows black screen after switching from mirror to extended
When changing `hypr/monitors.lua` from mirror mode to extended, Quickshell won't spawn background/bar layers on the new monitor even after `hyprctl reload` or restarting Quickshell. This is because Wayland clients need a `wl_output` announcement event, which only happens on a physical hotplug.

**Fix**: Unplug and replug the HDMI cable after applying the config change.

### Lutris overwrites hand-edited game configs
Lutris keeps each game's config in memory and writes it back over the YAML in `~/.local/share/lutris/games/`. Quit Lutris before editing a game's YAML by hand, or the edit gets reverted.

### Lutris game seems stuck downloading Proton before launch
With Wine version set to `GE-Proton` (latest), umu checks GitHub on each launch and downloads any newer GE-Proton (~500 MB) first. Pin a specific installed version in Lutris → Configure → Runner options → Wine version.

### Proton VPN `connect` fails with `401 Invalid access token`
The CLI login session expired. Fix: `protonvpn signout`, then `protonvpn signin <proton_username>` (password and 2FA are interactive, so the user runs it). `protonvpn connect` picks the server. The free plan can't choose a location: `--country XX` and named servers such as `'RO-FREE#17'` are refused.

### Lutris crashes under Miniconda's Python
Miniconda's Python comes first on PATH and Lutris crashes under it. Use `/usr/bin/python3 /usr/bin/lutris`, and `/usr/bin/python3 -c 'import lutris'` for its API.

### Adding a portable game to Lutris
No installer needed. Back up `~/.local/share/lutris/pga.db` with `sqlite3 .backup`, add a `games` row there and a config YAML in `~/.local/share/lutris/games/`, and give each game its own Wine prefix at `~/Games/<slug>`. Native Linux builds use the Linux runner. The entry appears only after restarting Lutris.

### Kernel update removes the running kernel's modules
Upgrading `linux` or `linux-lts` deletes `/usr/lib/modules/<running-version>`, so drivers not yet loaded (e.g. `snd-usb-audio`) can't load until a reboot. Reboot after any such update.

### JieLi USB headset missing after boot
If plugged in during boot, the kernel logs `cannot request logical cluster ID (err: -32)` and no headset sink appears. Unplug it, wait about 5 seconds, and plug it back in.
