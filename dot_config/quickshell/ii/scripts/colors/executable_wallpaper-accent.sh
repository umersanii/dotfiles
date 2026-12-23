#!/usr/bin/env bash
# Black & white base (matugen/templates/colors.json) + accents taken from the
# wallpaper. Grey wallpapers keep the pure black & white palette.
# Animated wallpapers (`.name.anim/` next to the picture) recolour their tree while they run,
# so for those the accents come from the live leaf colour instead of the picture.
# Usage: wallpaper-accent.sh [image]        (default: current wallpaper)
#        wallpaper-accent.sh --tree RRGGBB  (from WallpaperWind.qml when the leaf colour changes)
# Off switch: .appearance.wallpaperTheming.accentFromWallpaper = false
set -uo pipefail
CONFIG="$HOME/.config/illogical-impulse/config.json"
TEMPLATES="$HOME/.config/matugen/templates"
COLORS="$HOME/.local/state/quickshell/user/generated/colors.json"
MUSIC_BASE="$HOME/.cache/muser/base-colors.json"
TREE_COLOR="$HOME/.local/state/quickshell/user/generated/tree-color"

tree=""
if [ "${1:-}" = --tree ]; then
    tree="${2#\#}"; shift $#
    [[ "$tree" =~ ^[0-9a-fA-F]{6}$ ]] || exit 1
    [ "$tree" = "$(cat "$TREE_COLOR" 2>/dev/null)" ] && exit 0
    printf '%s\n' "$tree" > "$TREE_COLOR"
fi

img="${1:-$(jq -r '.background.wallpaperPath' "$CONFIG")}"
case "${img,,}" in *.mp4|*.webm|*.mkv|*.avi|*.mov) img=$(jq -r '.background.thumbnailPath' "$CONFIG") ;; esac
case "$img" in "$HOME/.cache/muser/"*) exit 0 ;; esac   # music tint, not a real wallpaper

name=$(basename "$img")
if [ -f "$(dirname "$img")/.${name%.*}.anim/meta.json" ]; then
    live=$(cat "$TREE_COLOR" 2>/dev/null)
elif [ -n "$tree" ]; then
    exit 0   # an ordinary picture: the leaf colour does not matter
fi
source=(image "$img" --prefer saturation)
[[ "${live:-}" =~ ^[0-9a-fA-F]{6}$ ]] && source=(color hex "#$live")

# Needs the fixed black & white palette there, not a matugen template
grep -q '{{' "$TEMPLATES/colors.json" 2>/dev/null && exit 0
palette=$(cat "$TEMPLATES/colors.json") || exit 1
if [ -f "$img" ] && [ "$(jq -r '.appearance.wallpaperTheming.accentFromWallpaper' "$CONFIG")" != false ]; then
    tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
    printf '[config]\nversion_check = false\n[templates.p]\ninput_path = "%s"\noutput_path = "%s"\n' \
        "$TEMPLATES/colors-live.json" "$tmp/live.json" > "$tmp/c.toml"
    src=$(matugen --config "$tmp/c.toml" "${source[@]}" --mode dark --type scheme-tonal-spot \
        --json hex 2>/dev/null | jq -r '.colors.source_color.dark.color' | tr -d '#')
    # Skip greys. 4285f4 is what matugen returns when an image has no colour at all.
    if [[ "$src" =~ ^[0-9a-fA-F]{6}$ && "${src,,}" != 4285f4 && -s "$tmp/live.json" ]]; then
        r=$((16#${src:0:2})) g=$((16#${src:2:2})) b=$((16#${src:4:2}))
        max=$r; ((g>max)) && max=$g; ((b>max)) && max=$b
        min=$r; ((g<min)) && min=$g; ((b<min)) && min=$b
        if [ "${source[0]}" = color ]; then
            # Live tree: accents fade in from black & white with the strength of the leaf
            # colour, so they change as slowly as the tree does
            palette=$(python3 - "$TEMPLATES/colors.json" "$tmp/live.json" $((max - min)) <<'PY'
import json, re, sys
base, live = (json.load(open(p)) for p in sys.argv[1:3])
t = min(1, max(0, (int(sys.argv[3]) - 8) / 100))
rgb = lambda c: [int(c[i:i + 2], 16) for i in (1, 3, 5)]
for k in base:
    if k in live and re.search("primary|secondary|tertiary|surface_tint", k):
        base[k] = "#%02x%02x%02x" % tuple(round(a + (b - a) * t) for a, b in zip(rgb(base[k]), rgb(live[k])))
print(json.dumps(base, indent=2))
PY
            ) || exit 1
        elif ((max - min >= 24)); then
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
