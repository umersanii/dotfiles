#!/usr/bin/env bash
# Toggle see-through windows (runtime only; resets to opaque on Hyprland reload).
# Opaque is the default in custom/general.lua.
ACTIVE=0.85
INACTIVE=0.75

current=$(hyprctl getoption decoration:active_opacity -j | jq '.float')
if awk -v c="$current" 'BEGIN { exit !(c >= 0.999) }'; then
    hyprctl eval "hl.config({ decoration = { active_opacity = $ACTIVE, inactive_opacity = $INACTIVE } })" >/dev/null
    notify-send -a "Windows" -t 1500 "See-through windows" "On"
else
    hyprctl eval "hl.config({ decoration = { active_opacity = 1.0, inactive_opacity = 1.0 } })" >/dev/null
    notify-send -a "Windows" -t 1500 "See-through windows" "Off"
fi
