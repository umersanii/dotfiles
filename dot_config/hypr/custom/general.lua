-- ######## Monitors (laptop + external) ########
hl.monitor({ output = "eDP-1",    mode = "preferred", position = "0x0",  scale = 1.25 })
hl.monitor({ output = "HDMI-A-1", mode = "preferred", position = "auto", scale = 1 })

-- Workspaces: eDP-1 owns 1-10, HDMI-A-1 owns 11-20
for i = 1, 10 do
    hl.workspace_rule({ workspace = tostring(i), monitor = "eDP-1", default = (i == 1), persistent = true })
end
for i = 11, 20 do
    hl.workspace_rule({ workspace = tostring(i), monitor = "HDMI-A-1", default = (i == 11), persistent = true })
end

hl.config({
    gestures = { workspace_swipe_use_r = true },
    decoration = {
        blur = {
            size = 4,
            passes = 1,
            noise = 0.305,
            vibrancy = 0.3,
            vibrancy_darkness = 0.3,
            popups = true,
            input_methods = false,
        },
        -- Opaque windows: black-on-near-black blur showed nothing but faded unfocused text.
        -- dim_inactive alone marks focus.
        active_opacity = 1.0,
        inactive_opacity = 1.0,
    },
    input = {
        kb_options = "numpad:mac",  -- numpad always types digits, even if NumLock gets pressed
        off_window_axis_events = 0,
        touchpad = { tap_to_click = true },
    },
    misc = { vrr = 0 },  -- VRR off: toggling it on fullscreen caused a black flash
    cursor = {
        no_hardware_cursors = true,
        zoom_disable_aa = false,
    },
    -- Render XWayland apps at native density (kills blurry text at 1.25 scale)
    xwayland = { force_zero_scaling = true },
})

hl.device({
    name = "syna2ba6:00-06cb:ce78-touchpad",
    enabled = true,
    natural_scroll = true,
    disable_while_typing = true,
    clickfinger_behavior = false,
    tap_to_click = true,
    scroll_factor = 0.7,
})

-- ######## Black & white colour override ########
-- Active border follows the shell accent (scripts/colors/wallpaper-accent.sh), white if unavailable
local accent = "FFFFFF"
local colors = io.open(os.getenv("HOME") .. "/.local/state/quickshell/user/generated/colors.json")
if colors then
    accent = colors:read("*a"):match('"primary":%s*"#(%x%x%x%x%x%x)"') or accent
    colors:close()
end
hl.config({
    general = { col = { active_border = "rgba(" .. accent .. "FF)", inactive_border = "rgba(33333355)" } },
    misc = { background_color = "rgba(000000FF)" },
})
hl.window_rule({ match = { pin = 1 }, border_color = "rgba(FFFFFFAA) rgba(FFFFFF77)" })

-- ######## Snappier switching ########
-- Defaults took 0.7 s (workspace slide), 1 s (border) and 0.8 s (dim) to settle
hl.animation({ leaf = "workspaces", enabled = true, speed = 2.5, bezier = "emphasizedDecel", style = "slide" })
hl.animation({ leaf = "windowsMove", enabled = true, speed = 2, bezier = "emphasizedDecel", style = "slide" })
hl.animation({ leaf = "border", enabled = true, speed = 1.5, bezier = "emphasizedDecel" })
hl.animation({ leaf = "fadeSwitch", enabled = true, speed = 1.5, bezier = "emphasizedDecel" })
hl.animation({ leaf = "fadeDim", enabled = true, speed = 1.5, bezier = "emphasizedDecel" })
