local exec = hl.dsp.exec_cmd
local qs = hl.dsp.global
local scripts = "~/.config/hypr/hyprland/scripts/"

-- ######## Free up defaults Sani remapped ########
for _, k in ipairs({
    "SUPER + Q", "SUPER + SHIFT + ALT + Q",  -- close moved to C
    "SUPER + C", "SUPER + X",                -- editors moved
    "SUPER + Return", "SUPER + T",           -- terminal moved to Z
    "SUPER + W", "SUPER + B",
    "XF86MonBrightnessUp", "XF86MonBrightnessDown",
}) do hl.unbind(k) end

-- ######## User ########
hl.bind("CTRL + SUPER + Slash", exec("xdg-open ~/.config/illogical-impulse/config.json"), { description = "Edit shell config" })
hl.bind("CTRL + SUPER + ALT + Slash", exec("xdg-open ~/.config/hypr/custom/keybinds.lua"), { description = "Edit user keybinds" })

-- ######## Windows ########
hl.bind("SUPER + C", hl.dsp.window.close(), { description = "Window: Close" })
hl.bind("SUPER + SHIFT + ALT + C", exec("hyprctl kill"), { description = "Window: Forcefully zap a window" })
hl.bind("SUPER + Y", exec("~/.config/hypr/custom/scripts/toggle-transparency.sh"), { description = "Window: Toggle see-through windows" })

-- ######## Apps ########
hl.bind("SUPER + Z", exec(terminal), { description = "App: Terminal" })
hl.bind("SUPER + B", exec(browser), { description = "App: Browser (Zen first)" })
hl.bind("SUPER + X", exec(codeEditor), { description = "App: Code editor" })
hl.bind("SUPER + U", exec(scripts .. "music-dashboard.sh"), { description = "Music dashboard" })
hl.bind("SUPER + SHIFT + U", exec(scripts .. "toggle-music-visual.sh"), { description = "Toggle music visual" })
hl.bind("SUPER + F12", exec("/home/sani/lanjour/journal-lock.sh"), { description = "Toggle journal lock" })

-- ######## Shell ########
hl.bind("SUPER + ALT + V", qs("quickshell:overviewPinnedClipboardToggle"), { description = "Pinned clipboard" })
hl.bind("SUPER + SHIFT + G", qs("quickshell:overlayQuickPinToggle"), { description = "Pin/unpin overlay widgets" })
hl.bind("SUPER + T", qs("quickshell:desktopTodoToggle"), { description = "Toggle desktop todo" })
hl.bind("SUPER + ALT + T", qs("quickshell:workTodoToggle"), { description = "Toggle work todo popup" })
hl.bind("SUPER + ALT + C", qs("quickshell:claudeStatsToggle"), { description = "Toggle Claude stats" })
hl.bind("SUPER + ALT + K", qs("quickshell:subtitlesToggle"), { description = "Toggle live subtitles" })
hl.bind("SUPER + ALT + L", exec("notify-send -a Wallpaper -t 1500 'Wallpaper lyrics' \"$(qs -c $qsConfig ipc call wallpaper toggleLyrics)\""), { description = "Toggle wallpaper lyrics" })

-- ######## Hardware / look ########
-- Brightness goes through quickshell so it changes the monitor the cursor is on (HDMI via DDC)
hl.bind("XF86MonBrightnessUp", exec("qs -c $qsConfig ipc call brightness increment || brightnessctl -c backlight s 5%+"), { locked = true, repeating = true })
hl.bind("XF86MonBrightnessDown", exec("qs -c $qsConfig ipc call brightness decrement || brightnessctl -c backlight s 5%-"), { locked = true, repeating = true })
-- Super + top row = media keys (works with Fn-lock on, where the row sends plain F1–F6)
hl.bind("SUPER + F1", exec("wpctl set-mute @DEFAULT_AUDIO_SINK@ toggle"), { locked = true, description = "Mute" })
hl.bind("SUPER + F2", exec("wpctl set-volume @DEFAULT_AUDIO_SINK@ 2%-"), { locked = true, repeating = true, description = "Volume down" })
hl.bind("SUPER + F3", exec("wpctl set-volume @DEFAULT_AUDIO_SINK@ 2%+ -l 1.5"), { locked = true, repeating = true, description = "Volume up" })
hl.bind("SUPER + F4", exec("wpctl set-mute @DEFAULT_AUDIO_SOURCE@ toggle"), { locked = true, description = "Mic mute" })
hl.bind("SUPER + F5", exec("qs -c $qsConfig ipc call brightness decrement || brightnessctl -c backlight s 5%-"), { locked = true, repeating = true, description = "Brightness down" })
hl.bind("SUPER + F6", exec("qs -c $qsConfig ipc call brightness increment || brightnessctl -c backlight s 5%+"), { locked = true, repeating = true, description = "Brightness up" })
hl.bind("SUPER + ALT + F7", exec(scripts .. "legion_rgb.sh breathing"), { description = "Keyboard RGB breathing" })
hl.bind("SUPER + ALT + F8", exec(scripts .. "legion_rgb.sh cycle-effect"), { description = "Keyboard RGB next effect" })
hl.bind("SUPER + ALT + F9", exec(scripts .. "legion_rgb.sh off"), { description = "Keyboard RGB off" })
hl.bind("SUPER + ALT + B", exec(scripts .. "toggle_blur.sh"), { description = "Toggle transparency" })
hl.bind("SUPER + ALT + N", exec(scripts .. "toggle_border.sh"), { description = "Toggle border/rounding/gaps" })
hl.bind("SUPER + ALT + Equal", exec(scripts .. "monitor-scale.sh up"), { description = "Increase monitor scale" })
hl.bind("SUPER + ALT + Minus", exec(scripts .. "monitor-scale.sh down"), { description = "Decrease monitor scale" })

-- Remap ` key to Enter
hl.bind("grave", exec("wtype -k Return"))
