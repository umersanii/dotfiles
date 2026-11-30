#!/bin/bash
# Toggle Hyprland window border, rounding, and gaps on/off

STATE_FILE="/tmp/hypr_border_off"

if [[ -f "$STATE_FILE" ]]; then
    # Currently OFF — restore border, rounding, and gaps
    # Lua config: `hyprctl keyword` is gone; dispatch a function that calls hl.config
    hyprctl dispatch 'function() hl.config({ general = { border_size = 1, gaps_in = 4, gaps_out = 5 }, decoration = { rounding = 18, rounding_power = 2.4 } }) end'
    rm -f "$STATE_FILE"
else
    # Currently ON — disable border and rounding, keep a hairline gap so adjacent windows stay distinguishable
    hyprctl dispatch 'function() hl.config({ general = { border_size = 0, gaps_in = 1, gaps_out = 1 }, decoration = { rounding = 0, rounding_power = 2 } }) end'
    touch "$STATE_FILE"
fi
