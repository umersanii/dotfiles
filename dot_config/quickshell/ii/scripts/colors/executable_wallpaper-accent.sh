#!/usr/bin/env bash
# Black & white base (matugen/templates/colors.json) + accents taken from the
# wallpaper. Grey wallpapers keep the pure black & white palette.
# Usage: wallpaper-accent.sh [image]   (default: current wallpaper)
# Off switch: .appearance.wallpaperTheming.accentFromWallpaper = false
set -uo pipefail
CONFIG="$HOME/.config/illogical-impulse/config.json"
TEMPLATES="$HOME/.config/matugen/templates"
COLORS="$HOME/.local/state/quickshell/user/generated/colors.json"
MUSIC_BASE="$HOME/.cache/muser/base-colors.json"

img="${1:-$(jq -r '.background.wallpaperPath' "$CONFIG")}"
case "${img,,}" in *.mp4|*.webm|*.mkv|*.avi|*.mov) img=$(jq -r '.background.thumbnailPath' "$CONFIG") ;; esac
case "$img" in "$HOME/.cache/muser/"*) exit 0 ;; esac   # music tint, not a real wallpaper

palette=$(cat "$TEMPLATES/colors.json")
if [ -f "$img" ] && [ "$(jq -r '.appearance.wallpaperTheming.accentFromWallpaper' "$CONFIG")" != false ]; then
    tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
    printf '[config]\nversion_check = false\n[templates.p]\ninput_path = "%s"\noutput_path = "%s"\n' \
        "$TEMPLATES/colors-live.json" "$tmp/live.json" > "$tmp/c.toml"
    src=$(matugen --config "$tmp/c.toml" image "$img" --mode dark --type scheme-tonal-spot \
        --prefer saturation --json hex 2>/dev/null | jq -r '.colors.source_color.dark.color' | tr -d '#')
    # Skip greys. 4285f4 is what matugen returns when an image has no colour at all.
    if [[ "$src" =~ ^[0-9a-fA-F]{6}$ && "${src,,}" != 4285f4 && -s "$tmp/live.json" ]]; then
        r=$((16#${src:0:2})) g=$((16#${src:2:2})) b=$((16#${src:4:2}))
        max=$r; ((g>max)) && max=$g; ((b>max)) && max=$b
        min=$r; ((g<min)) && min=$g; ((b<min)) && min=$b
        if ((max - min >= 24)); then
            palette=$(jq -s '.[0] + (.[1] | with_entries(select(.key | test("primary|secondary|tertiary|surface_tint"))))' \
                "$TEMPLATES/colors.json" "$tmp/live.json") || exit 1
        fi
    fi
fi
[ -n "$palette" ] || exit 1
if [ -f "$MUSIC_BASE" ]; then   # music accent is active: update what it restores to
    printf '%s\n' "$palette" > "$MUSIC_BASE"
    exit 0
fi
printf '%s\n' "$palette" > "$COLORS"
accent=$(jq -r .primary <<< "$palette" | tr -d '#')
hyprctl dispatch "function() hl.config({ general = { col = { active_border = \"rgba(${accent}FF)\" } } }) end" >/dev/null 2>&1
"$HOME/.config/hypr/hyprland/scripts/legion_rgb.sh" sync >/dev/null 2>&1 &   # keyboard lights
exit 0
