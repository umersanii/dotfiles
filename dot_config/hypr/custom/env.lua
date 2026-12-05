hl.env("TERMINAL", "kitty")
-- PRIME: use iGPU (card1) first, then dGPU (card0) for HDMI output
hl.env("WLR_DRM_DEVICES", "/dev/dri/card1:/dev/dri/card0")
-- Match GTK (gsettings) so Hyprland/XWayland don't fall back to Adwaita
hl.env("XCURSOR_THEME", "Bibata-Modern-Classic")
hl.env("XCURSOR_SIZE", "24")
