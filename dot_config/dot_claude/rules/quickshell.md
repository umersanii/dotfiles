---
paths:
  - "quickshell/ii/**"
---
- Material Symbols icon names must match the font exactly: wifi bars 1–3 are `network_wifi_N_bar`; `signal_wifi_N_bar` exists only for 0 and 4. An unknown name renders as literal text with no error, so check new names with `hb-shape` (HarfBuzz) against the font.
- A `Timer` placed directly inside `StyledPopup` fails the whole file (its default slot holds only popup content); keep the Timer in a named property instead.
- Hot reload keeps the first load error cached. After a failed load, fully restart: `qs -c ii kill`, then `hyprctl dispatch exec "qs -c ii"`.
