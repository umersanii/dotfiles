#!/bin/bash
# Toggle Hyprland transparency (opacity + blur) on/off

STATE_FILE="/tmp/hypr_transparency_off"

if [[ -f "$STATE_FILE" ]]; then
    # Transparency is currently OFF — restore it
    # Lua config: `hyprctl keyword` is gone; dispatch a function that calls hl.config
    hyprctl dispatch 'function() hl.config({ decoration = { active_opacity = 0.85, inactive_opacity = 0.65, blur = { enabled = true } } }) end'
    rm -f "$STATE_FILE"
else
    # Transparency is currently ON — disable it
    hyprctl dispatch 'function() hl.config({ decoration = { active_opacity = 1.0, inactive_opacity = 1.0, blur = { enabled = false } } }) end'
    touch "$STATE_FILE"
fi
