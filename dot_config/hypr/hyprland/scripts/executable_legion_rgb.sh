#!/usr/bin/env bash

set -euo pipefail

STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/legion-rgb"
STATE_FILE="$STATE_DIR/state"

# The keyboard follows the shell accent (matugen, scripts/colors/wallpaper-accent.sh).
# While music tints the shell, base-colors.json holds the wallpaper's own accent.
COLORS_FILE="${XDG_STATE_HOME:-$HOME/.local/state}/quickshell/user/generated/colors.json"
BASE_COLORS_FILE="$HOME/.cache/muser/base-colors.json"
MUSIC_LOCK="/tmp/music-keyboard-mode"

PALETTE=(
    FFFFFF # White
    FF0000 # Red
    00FF00 # Green
    0000FF # Blue
    FFFF00 # Yellow
    00FFFF # Cyan
    FF00FF # Magenta
    FF5500 # Orange
    55FF00 # Lime
    00FF55 # Spring Green
    0055FF # Azure
    5500FF # Violet
    FF0055 # Rose
)

EFFECTS=(
    "Direct"
    "Breathing"
    "Rainbow Wave"
    "Spectrum Cycle"
)


DEVICE_INDEX=""
BREATHING_SPEED=15

QUIET=""

notify() {
    [[ -n "$QUIET" ]] && return 0
    if command -v notify-send >/dev/null 2>&1; then
        notify-send "Legion Keyboard RGB" "$1"
    fi
}

require_openrgb() {
    if ! command -v openrgb >/dev/null 2>&1; then
        notify "openrgb is not installed. Install it first (e.g. yay -S openrgb)."
        echo "Error: openrgb command not found" >&2
        exit 1
    fi
}

resolve_device_index() {
    if [[ -n "$DEVICE_INDEX" ]]; then
        return
    fi

    local idx
    idx="$(openrgb --list-devices 2>/dev/null | awk '
        /^[0-9]+:/ {
            current=$1
            sub(":", "", current)
        }
        /Type:[[:space:]]+Laptop/ {
            print current
            exit
        }
    ')"

    DEVICE_INDEX="$idx"
}

openrgb_apply() {
    if [[ -n "$DEVICE_INDEX" ]]; then
        openrgb -d "$DEVICE_INDEX" "$@" >/dev/null
    else
        openrgb "$@" >/dev/null
    fi
}

# Accent as an LED colour: same hue, full brightness, stronger saturation, because
# pastel screen colours look white on LEDs. Greys stay white, faint tints stay faint.
accent_color() {
    local file="$COLORS_FILE" hex
    [[ -f "$BASE_COLORS_FILE" ]] && file="$BASE_COLORS_FILE"
    hex="$(jq -r '.primary // empty' "$file" 2>/dev/null | tr -cd '0-9a-fA-F')" || hex=""
    [[ "$hex" =~ ^[0-9a-fA-F]{6}$ ]] || hex="FFFFFF"
    python3 -c '
import colorsys, sys
c = sys.argv[1]
h, s, v = colorsys.rgb_to_hsv(*(int(c[i:i+2], 16) / 255 for i in (0, 2, 4)))
s = max(s, min(0.88, s * 3))
print("%02X%02X%02X" % tuple(round(x * 255) for x in colorsys.hsv_to_rgb(h, s, 1)))' "$hex" 2>/dev/null || echo FFFFFF
}

ensure_state_file() {
    mkdir -p "$STATE_DIR"

    if [[ ! -f "$STATE_FILE" ]]; then
        cat > "$STATE_FILE" <<EOF
COLOR_INDEX=0
EFFECT_INDEX=0
SOURCE=accent
EOF
    fi

    # shellcheck source=/dev/null
    source "$STATE_FILE"
    COLOR_INDEX="${COLOR_INDEX:-0}"
    EFFECT_INDEX="${EFFECT_INDEX:-0}"
    SOURCE="${SOURCE:-accent}" # accent, fixed (a colour picked by hand) or off
}

save_state() {
    cat > "$STATE_FILE" <<EOF
COLOR_INDEX=$COLOR_INDEX
EFFECT_INDEX=$EFFECT_INDEX
SOURCE=$SOURCE
FIXED=${FIXED:-}
EOF
}

set_static_color() {
    local hex="$1"
    require_openrgb
    resolve_device_index
    openrgb_apply --mode "Direct" --color "$hex"
    notify "Color set to #$hex"
}

set_effect() {
    local mode="$1"
    require_openrgb
    resolve_device_index

    if [[ "$mode" == "Breathing" ]]; then
        openrgb_apply --mode "$mode" --color "$(accent_color)" --speed "$BREATHING_SPEED"
    elif [[ "$mode" == "Direct" ]]; then
        openrgb_apply --mode "$mode" --color "$(accent_color)"
    else
        openrgb_apply --mode "$mode"
    fi

    notify "Effect set to $mode"
}

cycle_color() {
    ensure_state_file
    SOURCE=fixed
    COLOR_INDEX=$(( (COLOR_INDEX + 1) % ${#PALETTE[@]} ))
    FIXED="${PALETTE[$COLOR_INDEX]}"
    save_state
    set_static_color "$FIXED"
}

cycle_effect() {
    ensure_state_file
    SOURCE=accent
    EFFECT_INDEX=$(( (EFFECT_INDEX + 1) % ${#EFFECTS[@]} ))
    save_state
    set_effect "${EFFECTS[$EFFECT_INDEX]}"
}

# Called when the shell accent changes: same effect, new colour. Leaves the keyboard
# alone if it is off, has a hand-picked colour, or belongs to the music mode.
sync_accent() {
    QUIET=1
    ensure_state_file
    [[ "$SOURCE" == accent && ! ( -e "$MUSIC_LOCK" && -d "/proc/$(cat "$MUSIC_LOCK" 2>/dev/null)/fd" ) ]] || return 0
    case "${EFFECTS[$EFFECT_INDEX]}" in
        Direct|Breathing) set_effect "${EFFECTS[$EFFECT_INDEX]}" ;;
    esac
}

# Puts the keyboard back the way it was before the music mode took over.
restore() {
    QUIET=1
    ensure_state_file
    case "$SOURCE" in
        off) set_static_color 000000 ;;
        fixed) set_static_color "${FIXED:-FFFFFF}" ;;
        *) set_effect "${EFFECTS[$EFFECT_INDEX]}" ;;
    esac
}

usage() {
    cat <<'EOF'
Usage:
  legion_rgb.sh cycle-color
  legion_rgb.sh cycle-effect
  legion_rgb.sh color <HEX>     # Example: legion_rgb.sh color FF00AA
    legion_rgb.sh effect <MODE>   # Direct | Breathing | Rainbow Wave | Spectrum Cycle
    legion_rgb.sh breathing       # Breathing in the shell accent colour
    legion_rgb.sh sync            # Reapply the accent after it changed (quiet)
    legion_rgb.sh restore         # Reapply the saved state (quiet)
    legion_rgb.sh off             # Sets Direct mode with black color

Requires: openrgb
EOF
}

main() {
    local cmd="${1:-}"

    case "$cmd" in
        cycle-color)
            cycle_color
            ;;
        cycle-effect)
            cycle_effect
            ;;
        sync)
            sync_accent
            ;;
        restore)
            restore
            ;;
        breathing|white-breathing) # white-breathing is the old name
            ensure_state_file
            SOURCE=accent
            # Find Breathing index
            for i in "${!EFFECTS[@]}"; do
                if [[ "${EFFECTS[$i]}" == "Breathing" ]]; then
                    EFFECT_INDEX=$i
                    break
                fi
            done
            save_state
            set_effect "Breathing"
            ;;
        color)
            local hex="${2:-}"
            if [[ -z "$hex" || ! "$hex" =~ ^[0-9A-Fa-f]{6}$ ]]; then
                echo "Error: color must be a 6-digit hex value (e.g. FF00AA)" >&2
                exit 1
            fi
            ensure_state_file
            SOURCE=fixed
            FIXED="${hex^^}"
            save_state
            set_static_color "${hex^^}"
            ;;
        effect)
            local mode="${2:-}"
            if [[ -z "$mode" ]]; then
                echo "Error: missing effect mode" >&2
                exit 1
            fi
            case "${mode,,}" in
                direct)
                    set_effect "Direct"
                    ;;
                breathing)
                    set_effect "Breathing"
                    ;;
                rainbow-wave|rainbow_wave|rainbowwave)
                    set_effect "Rainbow Wave"
                    ;;
                spectrum-cycle|spectrum_cycle|spectrumcycle)
                    set_effect "Spectrum Cycle"
                    ;;
                *)
                    set_effect "$mode"
                    ;;
            esac
            ;;
        off)
            require_openrgb
            resolve_device_index
            ensure_state_file
            SOURCE=off
            save_state
            openrgb_apply --mode "Direct" --color "000000"
            notify "Keyboard backlight turned off"
            ;;
        -h|--help|help|"")
            usage
            ;;
        *)
            usage
            exit 1
            ;;
    esac
}

main "$@"
