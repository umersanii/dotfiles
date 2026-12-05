hl.on("hyprland.start", function ()
    hl.exec_cmd("~/.config/hypr/hyprland/scripts/reset-theme-boot.sh")
    hl.exec_cmd("~/.config/hypr/hyprland/scripts/legion_rgb.sh white-breathing")
    hl.exec_cmd([[hyprctl dispatch 'hl.dsp.focus({ workspace = 3 })']])
    -- KDE Connect daemon (phone sync: clipboard, notifications, files)
    hl.exec_cmd("kdeconnectd")
    -- Glasses reminder
    hl.exec_cmd("sleep 15 && $HOME/.local/bin/glasses-watch")
end)
