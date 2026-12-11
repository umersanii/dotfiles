-- Live subtitle overlay
local subs = { title = "^(whisper-subs)$" }
hl.window_rule({ match = subs, float = true })
hl.window_rule({ match = subs, pin = true })
hl.window_rule({ match = subs, move = { "25%", "1%" } })
hl.window_rule({ match = subs, size = { "50%", "7%" } })
hl.window_rule({ match = subs, border_size = 0 })
hl.window_rule({ match = subs, no_shadow = true })
hl.window_rule({ match = subs, no_initial_focus = true })

hl.window_rule({ match = { class = "^kitty$" }, tile = true })

-- Music dashboard: single web window (muser), 8px gap on all edges (screen: 2048x1280)
local music = { class = "^(python3)$", title = ".*Music Player" }
hl.window_rule({ match = music, float = true })
hl.window_rule({ match = music, size = { 2032, 1264 } })
hl.window_rule({ match = music, move = { 8, 8 } })
hl.window_rule({ match = music, border_size = 0 })
hl.window_rule({ match = music, no_shadow = true })
hl.window_rule({ match = music, decorate = false })
hl.window_rule({ match = music, opacity = "1.0 override 1.0 override" })

-- WhatsApp Web sidebar
local waweb = { class = "^(whatsapp-web)$" }
hl.window_rule({ match = waweb, float = true })
hl.window_rule({ match = waweb, size = { 500, 800 } })
hl.window_rule({ match = waweb, move = { 20, 100 } })

-- WhatsApp native desktop: pinned sidebar
local wa = { class = "^(whatsapp-for-linux|whatsapp-linux-desktop)$" }
hl.window_rule({ match = wa, float = true })
hl.window_rule({ match = wa, pin = true })
hl.window_rule({ match = wa, size = { "100%", "100%" } })
hl.window_rule({ match = wa, move = { 0, 0 } })

-- Claude stats popup
local cs = { namespace = "quickshell:claude-stats" }
hl.layer_rule({ match = cs, animation = "popin 95%" })
hl.layer_rule({ match = cs, blur = false })
hl.layer_rule({ match = cs, ignore_alpha = 0 })

-- Android emulator: float, or tiling stretches the window and leaves the phone in a corner
hl.window_rule({ match = { class = "^(Emulator)$" }, float = true })

-- beetle-emu's scrcpy view of the emulator: full monitor height, Pixel 6 (9:20) width
local beetle = { title = "^(beetle)$" }
hl.window_rule({ match = beetle, float = true })
hl.window_rule({ match = beetle, size = { "(monitor_h*0.43)", "(monitor_h*0.96)" } })
hl.window_rule({ match = beetle, center = true })
