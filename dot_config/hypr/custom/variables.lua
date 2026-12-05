-- Sani's app choices (ported from hyprland/keybinds.conf)
local launch = "~/.config/hypr/hyprland/scripts/launch_first_available.sh "
terminal    = launch .. "'kitty' 'foot' 'alacritty' 'wezterm' 'konsole' 'kgx' 'uxterm' 'xterm'"
fileManager = launch .. "'nautilus' 'dolphin' 'nemo' 'thunar' 'kitty fish -c yazi'"
browser     = launch .. "'zen-browser' 'google-chrome-stable' 'firefox'"
codeEditor  = launch .. "'code' 'codium' 'cursor' 'zed' 'zedit' 'zeditor' 'kate' 'gnome-text-editor' 'emacs' 'command -v nvim && kitty -1 nvim' 'command -v micro && kitty -1 micro'"
