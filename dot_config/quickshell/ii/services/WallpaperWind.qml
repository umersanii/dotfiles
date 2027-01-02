pragma Singleton
pragma ComponentBehavior: Bound

import qs.modules.common
import qs.services
import Quickshell
import Quickshell.Hyprland
import Quickshell.Io
import Quickshell.Services.UPower
import QtQuick

// Weather, wind, sun and moon for animated ASCII wallpapers. One shared clock, so
// every monitor shows the same moment. Real wind speed sets the pace; random
// lulls and gusts vary it.
Singleton {
    id: root

    property int players: 0       // animations currently on screen
    property real phase: 0        // position in the animation, in frames
    property real fallTime: 0     // seconds, for rain and snow
    property real gust: 0.6       // current multiplier, eases towards gustTarget
    property real gustTarget: 0.6
    property real easing: 0.5     // how quickly the wind changes, per second

    // Windows on every visible workspace: draw half as often to save power.
    readonly property bool covered: {
        const monitors = Hyprland.monitors?.values ?? [];
        const windows = HyprlandData.windowList ?? []; // both are empty while the shell starts
        return monitors.length > 0 && monitors.every(m => windows.some(w => w.workspace.id === m.activeWorkspace?.id)) === true;
    }
    // The card this shell draws on. One built into the processor takes about four times as long
    // per frame as a separate one, and shares its power and memory with everything else.
    property bool integrated: false
    Process {
        running: root.players > 0 // drawing, so the card is in use
        command: ["bash", "-c", `
            found=
            for node in $(readlink /proc/$1/fd/* | grep -o 'renderD[0-9]*' | sort -u); do
                device=$(readlink -f /sys/class/drm/$node/device)
                case $(cat $device/vendor) in
                    0x1002) (( $(cat $device/mem_info_vram_total) > 3 << 30 )) && found=separate ;; # built in: a small share of the RAM
                    0x8086) [[ $device == */0000:00:02.0 ]] || found=separate ;;
                    *) found=separate ;;
                esac
                found=\${found:-integrated}
            done
            echo $found`, "bash", Quickshell.processId]
        stdout: StdioCollector { onStreamFinished: root.integrated = text.trim() === "integrated" }
    }
    // Milliseconds between frames. The scene keeps its pace, it is only drawn less often.
    readonly property int frameTime: UPower.onBattery ? (covered ? 200 : writing ? 67 : 100)
                                   : covered ? 100
                                   : integrated ? (flee > 0 || writing ? 50 : 67)
                                   : flee > 0 || writing ? 33 : 50

    readonly property var cfg: Config.options.background.animation
    readonly property bool useWeather: cfg.weather
    // Weather in metric units. A preview replaces the real thing for a while.
    readonly property var calm: ({ code: 0, wind: 8, gusts: 14, cloudCover: 0, temp: 15, snowDepth: 0 })
    readonly property var samples: ({
        clear: { code: 0, wind: 6, gusts: 10, cloudCover: 0, temp: 20, snowDepth: 0 },
        cloudy: { code: 2, wind: 12, gusts: 20, cloudCover: 50, temp: 18, snowDepth: 0 },
        overcast: { code: 3, wind: 14, gusts: 24, cloudCover: 100, temp: 14, snowDepth: 0 },
        fog: { code: 45, wind: 3, gusts: 5, cloudCover: 60, temp: 8, snowDepth: 0 },
        haze: { code: 2, wind: 6, gusts: 9, cloudCover: 45, temp: 16, snowDepth: 0, haze: 3 },
        drizzle: { code: 51, wind: 8, gusts: 14, cloudCover: 90, temp: 14, snowDepth: 0 },
        rain: { code: 63, wind: 18, gusts: 32, cloudCover: 100, temp: 15, snowDepth: 0 },
        storm: { code: 95, wind: 38, gusts: 75, cloudCover: 100, temp: 22, snowDepth: 0 },
        hail: { code: 99, wind: 34, gusts: 70, cloudCover: 100, temp: 16, snowDepth: 0 },
        snow: { code: 73, wind: 8, gusts: 15, cloudCover: 100, temp: -2, snowDepth: 0.08 },
        frost: { code: 0, wind: 4, gusts: 6, cloudCover: 0, temp: -4, snowDepth: 0 },
        heat: { code: 0, wind: 7, gusts: 14, cloudCover: 0, temp: 43, snowDepth: 0 },
        wind: { code: 1, wind: 50, gusts: 85, cloudCover: 30, temp: 18, snowDepth: 0 }
    })
    property string previewName: ""
    readonly property var wx: samples[previewName] ?? (useWeather ? Weather.data.scene : null) ?? calm
    readonly property int code: wx.code
    readonly property real windKmh: wx.wind
    // 1 = the speed of the original clip. Calm 0.2, breeze (20 km/h) 0.5, gale 1.1
    readonly property real base: Math.min(1.1, 0.2 + windKmh * 0.015) * cfg.speed
    readonly property real slant: Math.min(0.8, windKmh * 0.02) // cells sideways per row

    // How hard the wind leans on the tree right now: nothing up to 16 km/h, everything at 60.
    // Lulls let the tree up again, gusts reach for the measured gust speed.
    property real push: 0 // follows pushTarget, so a change of weather never snaps the tree upright
    readonly property real pushTarget: {
        const now = windKmh * (0.55 + 0.45 * Math.min(1, gust)) + Math.max(0, wx.gusts - windKmh) * Math.max(0, Math.min(1, gust - 1));
        const f = Math.max(0, Math.min(1, (now - 16) / 44));
        return f * f * (3 - 2 * f);
    }

    // WMO weather codes (Open-Meteo)
    readonly property real rain: code === 95 && wx.dry ? 0 : ({
        51: 0.2, 53: 0.3, 55: 0.4, 56: 0.25, 57: 0.4, 61: 0.45, 63: 0.6, 65: 1, 66: 0.45, 67: 0.8,
        80: 0.45, 81: 0.65, 82: 1, 95: 0.8, 96: 0.8, 99: 1
    })[code] ?? 0
    readonly property real snow: ({ 71: 0.35, 73: 0.6, 75: 1, 77: 0.4, 85: 0.5, 86: 1 })[code] ?? 0
    readonly property real hail: ({ 96: 0.5, 99: 1 })[code] ?? 0
    // Haze and smoke are thin fog: 0.3 when one can see 5 km, 0.5 at 1 km
    readonly property real haze: wx.haze >= 0 ? 0.6 * Math.max(0, 1 - wx.haze / 10) : 0
    readonly property real fog: ({ 45: 0.85, 48: 0.95 })[code] ?? haze
    readonly property bool storm: code >= 95
    readonly property real cloud: {
        if (rain > 0 || snow > 0) return 0.85;
        if (code === 45 || code === 48) return 0; // the fog itself hides the sky
        if (wx.cloudCover >= 0) return wx.cloudCover < 8 ? 0 : 0.1 + 0.65 * wx.cloudCover / 100;
        return code === 1 ? 0.15 : code === 2 ? 0.35 : code === 3 ? 0.75 : 0;
    }
    // Lying snow by measured depth (10 cm = full), a light cover while it snows, frost at or below 0 °C
    readonly property real snowCover: Math.min(1, Math.max(wx.snowDepth * 10, snow > 0 ? 0.35 + 0.4 * snow : 0, code === 48 || wx.temp <= 0 ? 0.3 : 0))
    readonly property real heat: Math.max(0, Math.min(1, (wx.temp - 34) / 8))

    // Lightning: one soft pulse per strike, no strobing
    property real flash: 0
    property real boltSeed: 0
    Timer {
        interval: 5000
        repeat: true
        running: root.players > 0 && root.storm
        onTriggered: {
            root.boltSeed = Math.floor(Math.random() * 900) + 1;
            flashAnim.restart();
            interval = 5000 + Math.random() * 16000;
        }
    }
    SequentialAnimation {
        id: flashAnim
        NumberAnimation { target: root; property: "flash"; to: 1; duration: 90; easing.type: Easing.OutQuad }
        NumberAnimation { target: root; property: "flash"; to: 0; duration: 1100; easing.type: Easing.OutCubic }
    }

    Timer {
        id: weatherPreviewTimer
        onTriggered: root.previewName = ""
    }

    // --- Landscape ---
    readonly property var scenes: ["meadow", "lake", "giant", "island"]
    property string previewSceneName: ""
    readonly property int scene: Math.max(0, scenes.indexOf(previewSceneName || cfg.scene))
    Timer {
        id: scenePreviewTimer
        onTriggered: root.previewSceneName = ""
    }

    // --- Leaf colour ---
    readonly property var trees: ({
        gold: { amount: 0, color: "#ffd159", shade: "#b5702a" }, // the clip's own colours
        spring: { amount: 1, color: "#c4ff6b", shade: "#6fb03c" },
        summer: { amount: 1, color: "#74d650", shade: "#357d35" },
        lateSummer: { amount: 1, color: "#b8d44c", shade: "#728a30" },
        amber: { amount: 1, color: "#ffb440", shade: "#a05422" },
        winter: { amount: 1, color: "#f4f7fc", shade: "#8c95a6" }, // snow white
        thaw: { amount: 1, color: "#fbf2dd", shade: "#a3967c" },
        pink: { amount: 1, color: "#ffa3c4", shade: "#b8527c" }, // blossom
        petals: { amount: 1, color: "#fdeef0", shade: "#a8979c" }, // blossom fading; pink straight to green would turn brown
        red: { amount: 1, color: "#ff6a3d", shade: "#a82a1e" },
        silver: { amount: 1, color: "#dfe6f0", shade: "#7d8797" }
    })
    // Day of the year on which each colour is at its peak (northern hemisphere). Neighbours always
    // differ, so the tree changes a little every day: white on 21 Dec, pink on 26 Mar,
    // green on 21 Jun, gold on 17 Oct.
    readonly property var seasons: [[45, "thaw"], [85, "pink"], [107, "petals"], [125, "spring"], [172, "summer"], [240, "lateSummer"],
        [290, "gold"], [325, "amber"], [355, "winter"]]
    property string previewTreeName: ""
    property real previewYear: -1 // >= 0 while a sped-up year is playing, in days from today
    readonly property int dayOfYear: previewYear >= 0 ? (today + Math.floor(previewYear) - 1) % 365 + 1 : today
    readonly property int today: Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(now.getFullYear(), 0, 0)) / 86400000)
    readonly property var leaves: {
        const own = trees[previewTreeName] ?? leavesOn(dayOfYear);
        if (!MusicColors.key) return own;
        // Music tints the leaves with the colour of the album art
        const part = 0.45;
        const amount = own.amount + (1 - own.amount) * part;
        const art = Qt.color("#" + MusicColors.key);
        const blend = (x, light) => {
            const p = Qt.color(x), q = Qt.hsla(Math.max(0, art.hslHue), Math.max(0.55, art.hslSaturation), light, 1);
            const w = part / amount;
            return Qt.rgba(p.r + (q.r - p.r) * w, p.g + (q.g - p.g) * w, p.b + (q.b - p.b) * w, 1);
        };
        return { amount: amount, color: blend(own.color, 0.66), shade: blend(own.shade, 0.36) };
    }
    function leavesOn(day) {
        if (trees[cfg.tree]) return trees[cfg.tree];
        let i = seasons.length - 1; // from the last entry round to the first of next year
        for (let k = 0; k < seasons.length - 1; k++)
            if (day >= seasons[k][0] && day < seasons[k + 1][0]) i = k;
        const from = seasons[i], to = seasons[(i + 1) % seasons.length];
        // Days since the last peak, over days between the two
        const span = (to[0] - from[0] + 365) % 365;
        const f = Math.min(1, ((day - from[0] + 365) % 365) / span);
        const a = trees[from[1]], b = trees[to[1]];
        const amount = a.amount + (b.amount - a.amount) * f;
        const w = amount > 0 ? b.amount * f / amount : f; // the clip's own gold (amount 0) adds no colour
        const blend = (x, y) => {
            const p = Qt.color(x), q = Qt.color(y);
            return Qt.rgba(p.r + (q.r - p.r) * w, p.g + (q.g - p.g) * w, p.b + (q.b - p.b) * w, 1);
        };
        return { amount: amount, color: blend(a.color, b.color), shade: blend(a.shade, b.shade) };
    }
    // Bar, borders and keyboard take their accent from today's leaves. Previews leave them alone.
    readonly property string accentColor: Qt.color(leavesOn(today).color).toString()
    onAccentColorChanged: accentTimer.restart()
    Timer {
        id: accentTimer
        interval: 3000
        running: true
        onTriggered: {
            if (root.previewDays >= 0 || root.wayBack >= 0) return restart(); // the date is not the real one
            Quickshell.execDetached(["bash", Quickshell.shellPath("scripts/colors/wallpaper-accent.sh"), "--tree", root.accentColor]);
        }
    }
    NumberAnimation {
        id: yearPreview
        target: root
        property: "previewYear"
        from: 0
        to: 365
        onStopped: root.previewYear = -1
    }
    Timer {
        id: treePreviewTimer
        onTriggered: root.previewTreeName = ""
    }

    // --- Words of the song, written in the sky while they are sung ---
    property string lyrics: "" // "searching", "found", "none", or empty without music
    property string wordSheet: ""
    property point wordTiles: Qt.point(1, 1)
    property int wordNow: -1
    property real wordAge: 0
    property int wordOld: -1
    property real wordGone: 0
    property vector4d sung: noWord // the word sung now: from, to in reading order (0..1), and the one before
    readonly property vector4d noWord: Qt.vector4d(-1, -1, -1, -1)
    property real sungAge: 0
    readonly property color wordTint: Appearance.m3colors.m3primary
    property var nextSheet: null // waits until the last words of the song before are gone
    property int nextWord: -1
    property string previewText: ""
    readonly property bool writing: wordOld >= 0 || (wordNow >= 0 && wordAge < 1)
    property string singer: "" // the player, kept through a short break
    readonly property string heard: MusicColors.player
    onHeardChanged: if (heard) singer = heard
    Component.onCompleted: if (heard) singer = heard
    readonly property string lyricsFor: previewText ? "--text" : cfg.lyrics && MusicColors.singing && players > 0 ? singer : ""
    onLyricsForChanged: {
        lyrics = lyricsFor ? "searching" : "";
        nextSheet = null;
        write(-1);
    }
    Variants {
        model: root.lyricsFor ? [root.lyricsFor] : []
        Process {
            required property string modelData
            running: true
            command: ["setpriv", "--pdeathsig", "TERM", "python3", `${Quickshell.env("HOME")}/.config/hypr/hyprland/scripts/wallpaper-lyrics.py`, modelData]
                .concat(modelData === "--text" ? [root.previewText] : [])
            stdout: SplitParser {
                onRead: line => {
                    const news = JSON.parse(line);
                    if (news.state) root.lyrics = news.state;
                    if (news.sheet) {
                        root.nextSheet = news;
                        root.sung = root.noWord;
                    }
                    if (news.sung) {
                        root.sung = Qt.vector4d(news.sung[0], news.sung[1], root.sung.x, root.sung.y);
                        root.sungAge = 0;
                    }
                    if (news.line === undefined) return;
                    if (root.nextSheet) root.nextWord = news.line;
                    else root.write(news.line);
                }
            }
            onExited: code => {
                if (code !== 0 && root.lyrics === "searching") root.lyrics = "none";
            }
        }
    }
    function write(tile: int): void {
        nextWord = -1;
        if (wordNow >= 0) {
            wordOld = wordNow;
            wordGone = 0;
        }
        wordNow = tile;
        sung = noWord;
        wordAge = wordOld >= 0 ? -0.15 : 0; // the words before let go first
    }
    Timer {
        id: textPreviewTimer
        onTriggered: root.previewText = ""
    }

    // --- Birds: they come with music that has no words, and rush off when it stops ---
    property real birds: 0   // seconds since they came
    property real flee: 0    // seconds since the music stopped, while they rush off the screen
    property bool previewBirds: false
    property real beat: 1000  // seconds since the last beat
    property real lastBeat: 0
    property real beatPower: 1 // 0..1, how strong it was
    Process { // listens for the beat, only while there are words or birds to move with it
        running: root.singing && (root.lyrics === "found" || root.flock) && root.players > 0 && !root.covered
        environment: ({ OMP_NUM_THREADS: "1", OPENBLAS_NUM_THREADS: "1" })
        command: ["setpriv", "--pdeathsig", "TERM", "python3", `${Quickshell.env("HOME")}/.config/hypr/hyprland/scripts/music-beats.py`]
        stdout: SplitParser {
            onRead: strength => {
                root.lastBeat = Date.now();
                root.beatPower = 0.35 + 0.65 * (Number(strength) || 0);
            }
        }
    }
    readonly property bool singing: MusicColors.singing || previewBirds
    readonly property bool flock: previewBirds || (cfg.birds && singing && !previewText && (!cfg.lyrics || lyrics === "none"))
    Timer {
        id: birdPreviewTimer
        onTriggered: root.previewBirds = false
    }

    // --- Sun and moon ---
    property real drift: 0        // how far the clouds have travelled, in cells; negative = left, like rain and leaves
    property real previewDays: -1 // >= 0 while a sped-up day is playing
    property real previewLength: 40
    property date now: new Date()

    function clockMinutes(text, fallback) {
        const m = /^(\d{1,2}):(\d{2})/.exec(text ?? "");
        return m ? parseInt(m[1]) * 60 + parseInt(m[2]) : fallback;
    }
    readonly property real sunrise: clockMinutes(Weather.data.sunrise, 390)
    readonly property real sunset: Math.max(sunrise + 60, clockMinutes(Weather.data.sunset, 1080))
    readonly property real dayLength: sunset - sunrise
    readonly property real minutes: now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60

    // t: 0 rising, 1 setting, beyond = below the horizon. East (rising) is on the left.
    function place(t, downLength, upLength, height = 1) {
        const tNight = t > 1 ? (t - 1) * upLength / downLength : 0;
        const alt = t <= 1 ? height * Math.sin(Math.PI * t) : -Math.sin(Math.PI * Math.min(1, tNight));
        const x = t <= 1 ? t : tNight < 0.5 ? 1 : 0;
        // -1 rising .. 1 setting, and gently back while below the horizon
        const lean = t <= 1 ? -Math.cos(Math.PI * t) : Math.cos(Math.PI * Math.min(1, tNight));
        return { alt: alt, x: 0.06 + 0.88 * x, y: 0.865 - 0.735 * alt, lean: lean };
    }
    readonly property var sun: {
        if (!cfg.dayNight) return { alt: -1, x: 0.5, y: 2 };
        const since = (minutes - sunrise + 1440) % 1440;
        return place(since / dayLength, 1440 - dayLength, dayLength);
    }
    // The real moon over the place the weather is for, good to a minute or two
    function moonSky(ms, latitude, longitude) {
        const rad = Math.PI / 180, s = a => Math.sin(a * rad), c = a => Math.cos(a * rad);
        const d = ms / 86400000 - 10957.5, T = d / 36525; // days and centuries since 2000-01-01 12:00 UTC
        const L = 218.3165 + 481267.8813 * T, M = 357.5291 + 35999.0503 * T, m = 134.9634 + 477198.8675 * T;
        const E = 297.8502 + 445267.1114 * T, F = 93.2721 + 483202.0175 * T;
        const lon = L + 6.289 * s(m) + 1.274 * s(2 * E - m) + 0.658 * s(2 * E) + 0.214 * s(2 * m) - 0.186 * s(M) - 0.114 * s(2 * F)
            + 0.059 * s(2 * E - 2 * m) + 0.057 * s(2 * E - M - m) + 0.053 * s(2 * E + m) + 0.046 * s(2 * E - M);
        const lat = 5.128 * s(F) + 0.281 * s(m + F) + 0.278 * s(m - F) + 0.173 * s(2 * E - F);
        const sunLon = 280.4665 + 36000.7698 * T + 1.915 * s(M) + 0.020 * s(2 * M);
        const tilt = 23.4393;
        const ra = Math.atan2(s(lon) * c(tilt) - Math.tan(lat * rad) * s(tilt), c(lon)) / rad;
        const dec = Math.asin(s(lat) * c(tilt) + c(lat) * s(tilt) * s(lon)) / rad;
        const hour = 280.46062 + 360.98564737 * d + longitude - ra; // 0 = due south
        // Half of its way above the horizon, in degrees of turning
        const half = Math.acos(Math.max(-0.99, Math.min(0.99, (s(0.125) - s(latitude) * s(dec)) / (c(latitude) * c(dec))))) / rad;
        return {
            phase: (((lon - sunLon) % 360 + 360) % 360) / 360,
            since: ((hour + half) % 360 + 360) % 360,
            up: 2 * half,
            peak: 90 - Math.abs(latitude - dec)
        };
    }
    readonly property var moonNow: {
        const here = Weather.getCityCoordinates(Weather.city);
        const gps = Weather.gpsActive && Weather.location.valid;
        return moonSky(now.getTime(), gps ? Weather.location.lat : here.lat, gps ? Weather.location.long : here.lon);
    }
    readonly property real moonPhase: moonNow.phase // 0 new, 0.25 first quarter, 0.5 full
    readonly property var moon: {
        const m = moonNow;
        // Low moons pass lower than high ones, but all of them clear the crown of the tree
        const height = 0.62 + 0.38 * Math.sin(Math.max(0, m.peak) * Math.PI / 180);
        return place(m.since / m.up, 360 - m.up, m.up, height);
    }

    Timer {
        interval: 5000
        repeat: true
        triggeredOnStart: true
        running: root.players > 0 && root.previewDays < 0
        onTriggered: root.catchUp()
    }
    // After a pause (lid closed, screen locked, wallpaper covered) the sky moves on to the
    // present within a few seconds instead of jumping there
    property real awayFrom: 0
    property real wayBack: -1 // 0..1 while catching up
    property real wayLength: 1 // seconds
    function catchUp() {
        if (wayBack >= 0) return;
        const real = Date.now(), day = 86400000;
        const away = (real - now.getTime()) % day; // whole days are skipped
        if (Math.abs(away) < 120000) {
            now = new Date(real);
            return;
        }
        awayFrom = real - away;
        wayLength = Math.min(9, 3 + Math.abs(away) / 3600000 * 0.6);
        wayBack = 0;
    }
    IpcHandler {
        target: "wallpaper"
        // Plays the next 24 hours in `seconds`, then returns to the real time
        function previewDay(seconds: int): void {
            root.previewLength = Math.max(5, seconds);
            root.previewDays = 0;
        }
        // Plays the leaf colours of the next 365 days in `seconds`, then returns to today
        function previewYear(seconds: int): void {
            yearPreview.duration = Math.max(10, seconds) * 1000;
            yearPreview.restart();
        }
        // Lets birds in for `seconds`, as music does
        function previewBirds(seconds: int): void {
            root.previewBirds = true;
            birdPreviewTimer.interval = Math.max(5, seconds) * 1000;
            birdPreviewTimer.restart();
        }
        // Writes a text in the sky for `seconds`, as the words of a song
        function previewLyrics(text: string, seconds: int): void {
            root.previewText = "";
            root.previewText = text;
            textPreviewTimer.interval = Math.max(5, seconds) * 1000;
            textPreviewTimer.restart();
        }
        // Words of the song in the sky on or off, remembered in the config
        function toggleLyrics(): string {
            root.cfg.lyrics = !root.cfg.lyrics;
            return root.cfg.lyrics ? "On" : "Off";
        }
        // Shows what coming back after `hours` looks like
        function previewReturn(hours: real): void {
            root.now = new Date(Date.now() - Math.max(0.1, Math.min(23.9, hours)) * 3600000);
            root.catchUp();
        }
        // Shows one kind of weather for `seconds`, then returns to the real weather
        function previewWeather(name: string, seconds: int): string {
            if (!root.samples[name]) return "Choose one of: " + Object.keys(root.samples).join(", ");
            root.previewName = name;
            weatherPreviewTimer.interval = Math.max(5, seconds) * 1000;
            weatherPreviewTimer.restart();
            return "Showing " + name;
        }
        // Shows one landscape for `seconds`, then returns to the configured one
        function previewScene(name: string, seconds: int): string {
            if (!root.scenes.includes(name)) return "Choose one of: " + root.scenes.join(", ");
            root.previewSceneName = name;
            scenePreviewTimer.interval = Math.max(5, seconds) * 1000;
            scenePreviewTimer.restart();
            return "Showing " + name;
        }
        // Shows one leaf colour for `seconds`, then returns to the configured one
        function previewTree(name: string, seconds: int): string {
            if (!root.trees[name]) return "Choose one of: " + Object.keys(root.trees).join(", ");
            root.previewTreeName = name;
            treePreviewTimer.interval = Math.max(5, seconds) * 1000;
            treePreviewTimer.restart();
            return "Showing " + name;
        }
        function state(): string {
            return JSON.stringify({ time: root.now.toString(), sunrise: root.sunrise, sunset: root.sunset, sun: root.sun, moon: root.moon,
                moonPhase: root.moonPhase, scene: root.scenes[root.scene], weather: root.wx, dayOfYear: root.dayOfYear, leaves: root.leaves, preview: root.previewName, fog: root.fog, snowCover: root.snowCover, storm: root.storm, gust: root.gust, push: root.push, lyrics: root.lyrics, singer: root.singer, word: root.wordNow, wordAge: root.wordAge, sung: [root.sung.x, root.sung.y], sungAge: root.sungAge, beatPower: root.beatPower, birds: root.birds, flee: root.flee, beat: root.beat, music: MusicColors.playing, key: MusicColors.key, phase: root.phase, cloud: root.cloud, rain: root.rain, players: root.players, integrated: root.integrated, onBattery: UPower.onBattery, fps: 1000 / root.frameTime });
        }
    }

    function nextGust() {
        const r = Math.random();
        // Mostly lulls and light air, sometimes a real gust
        gustTarget = r < 0.35 ? 0.25 + Math.random() * 0.25
                   : r < 0.8 ? 0.6 + Math.random() * 0.5
                   : 1.4 + Math.random() * Math.max(0.4, Math.min(1.4, (wx.gusts / Math.max(4, windKmh) - 1) * 0.8));
        easing = gustTarget > gust ? 0.9 : 0.4; // gusts arrive faster than they fade
        gustTimer.interval = (gustTarget > 1.3 ? 1500 + Math.random() * 2500 : 3000 + Math.random() * 7000);
    }

    Timer {
        id: gustTimer
        interval: 2000
        repeat: true
        running: root.players > 0
        onTriggered: root.nextGust()
    }
    Timer {
        property real last: 0
        interval: root.frameTime
        repeat: true
        running: root.players > 0
        onRunningChanged: last = 0
        onTriggered: {
            const now = Date.now();
            const dt = last > 0 ? Math.min(0.2, (now - last) / 1000) : 0;
            last = now;
            if (root.wayBack >= 0 && root.previewDays < 0) {
                const w = Math.min(1, root.wayBack + dt / root.wayLength);
                root.wayBack = w >= 1 ? -1 : w;
                root.now = new Date(root.awayFrom + (now - root.awayFrom) * w * w * (3 - 2 * w));
            }
            root.gust += (root.gustTarget - root.gust) * Math.min(1, dt * root.easing);
            root.push += (root.pushTarget - root.push) * Math.min(1, dt * 1.2);
            if (root.push < 0.001 && root.pushTarget === 0) root.push = 0;
            root.phase = (root.phase + dt * 20 * root.base * root.gust) % 1e6;
            root.drift = (root.drift - dt * (0.3 + root.windKmh * 0.05) * (0.6 + 0.4 * root.gust)) % 100000;
            if (root.previewDays >= 0) {
                root.previewDays += dt / root.previewLength;
                if (root.previewDays >= 1) root.previewDays = -1;
                root.now = new Date(now + Math.max(0, root.previewDays) * 86400000);
            }
            root.fallTime = (root.fallTime + dt) % 3600;
            root.beat = Math.min(1000, (now - root.lastBeat) / 1000);
            // Once startled they all leave, even if the music comes back; then a new flock may come
            if (root.birds > 0 && (root.flee > 0 || !root.flock)) root.flee += dt;
            if (root.flee > 3.4) root.flee = root.birds = 0;
            else if (root.flock || root.flee > 0) root.birds += dt;
            if (root.wordNow >= 0) root.wordAge += dt;
            root.sungAge = Math.min(1000, root.sungAge + dt);
            if (root.wordOld >= 0 && (root.wordGone += dt) > 1.7) root.wordOld = -1;
            if (root.nextSheet && root.wordNow < 0 && root.wordOld < 0) {
                const next = root.nextWord;
                root.wordSheet = root.nextSheet.sheet;
                root.wordTiles = Qt.point(root.nextSheet.tiles[0], root.nextSheet.tiles[1]);
                root.nextSheet = null;
                const word = root.sung; // may have come before the sheet was in use
                root.write(next);
                root.sung = word;
            }
        }
    }
}
