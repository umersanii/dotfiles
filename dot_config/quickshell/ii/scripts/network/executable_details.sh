#!/usr/bin/env bash
# key=value facts for the bar's network popup (modules/ii/bar/NetworkPopup.qml).
# Runs only while the popup is open.
export LC_ALL=C
read -r gw dev < <(ip -4 route show table main default | awk '
    { m = 0; g = ""; d = ""
      for (i = 1; i < NF; i++) { if ($i == "via") g = $(i+1); if ($i == "dev") d = $(i+1); if ($i == "metric") m = $(i+1) }
      if (g != "" && (best == "" || m + 0 < best + 0)) { best = m; bg = g; bd = d } }
    END { print bg, bd }')
echo "device=$dev"
echo "gateway=$gw"
[ -n "$dev" ] && echo "ip=$(ip -4 -o addr show dev "$dev" scope global | awk '{ sub("/.*", "", $4); print $4; exit }')"
if [ -n "$dev" ] && [ ! -d "/sys/class/net/$dev/wireless" ]; then
    echo "linkspeed=$(cat "/sys/class/net/$dev/speed" 2>/dev/null)"
fi
nmcli -g ACTIVE,SIGNAL,SSID device wifi list --rescan no 2>/dev/null |
    awk '/^yes:/ { sub(/^yes:/, ""); s = $0; sub(/:.*/, "", s); sub(/^[0-9]+:/, ""); gsub(/\\:/, ":"); print "signal=" s; print "ssid=" $0; exit }'

ms() { ping -n -c1 -W2 "$1" 2>/dev/null | awk -F'time=' '/time=/ { print $2 + 0; exit }'; }
[ -n "$gw" ] && echo "router=$(ms "$gw")" &
echo "internet=$(ms 1.1.1.1)" &
wait
