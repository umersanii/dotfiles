pragma Singleton
pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io

// Knows whether music is playing in any player, and the main colour of its album art.
// Runs the album colour scripts for bar, borders and keyboard meanwhile.
Singleton {
    id: root

    readonly property bool heard: MprisController.players.some(p => p.isPlaying && isMusic(p))
    // The player heard, by the name playerctl uses
    readonly property string player: (MprisController.players.find(p => p.isPlaying && isMusic(p))?.dbusName ?? "").replace("org.mpris.MediaPlayer2.", "")
    property bool playing: false // stays on through the gap between two songs
    property bool singing: false // the same with a shorter patience, for the birds
    property string key: ""      // "rrggbb", empty without music or with grey art

    // Browsers and video players also play videos. Same rules as in cava-colors.py.
    function isMusic(player): bool {
        const name = player.dbusName ?? "";
        const url = String(player.metadata?.["xesam:url"] ?? "");
        if (/firefox|zen|chrom|edge|brave|vivaldi|opera|plasma-browser/i.test(name))
            return /music\.youtube|spotify|soundcloud|music\.apple|deezer|tidal|bandcamp/.test(url);
        if (/mpv|vlc|celluloid|totem|haruna/i.test(name)) return (player.trackAlbum ?? "") !== "";
        return true;
    }

    onHeardChanged: {
        if (heard) playing = singing = true;
        else {
            gap.restart();
            breath.restart();
        }
    }
    Component.onCompleted: if (heard) playing = singing = true
    Timer {
        id: breath
        interval: 700
        onTriggered: if (!root.heard) root.singing = false
    }
    Timer {
        id: gap
        interval: 8000
        onTriggered: if (!root.heard) root.playing = false
    }

    Process {
        running: root.playing
        // --pdeathsig: ends with the shell, else a leftover keeps the lock and the next run waits forever
        command: ["setpriv", "--pdeathsig", "TERM", "bash", `${Quickshell.env("HOME")}/.config/hypr/hyprland/scripts/music-colors.sh`]
        stdout: SplitParser {
            onRead: line => {
                if (/^[0-9a-f]{6}$/i.test(line)) root.key = line === "888888" ? "" : line;
            }
        }
        onExited: root.key = ""
    }
}
