pragma Singleton
pragma ComponentBehavior: Bound

import qs.modules.common
import Quickshell
import Quickshell.Io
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

    readonly property var cfg: Config.options.background.animation
    readonly property bool useWeather: cfg.weather
    readonly property int code: useWeather ? (parseInt(Weather.data.wCode) || 0) : 0
    readonly property real windKmh: {
        if (!useWeather) return 8;
        const speed = parseFloat(Weather.data.wind) || 0;
        return Config.options.bar.weather.useUSCS ? speed * 1.609 : speed;
    }
    // 1 = the speed of the original clip. Calm 0.2, breeze (20 km/h) 0.5, gale 1.1
    readonly property real base: Math.min(1.1, 0.2 + windKmh * 0.015) * cfg.speed
    readonly property real slant: Math.min(0.8, windKmh * 0.02) // cells sideways per row

    // WMO weather codes (Open-Meteo)
    readonly property real cloud: code === 1 ? 0.15 : code === 2 ? 0.35 : code === 3 ? 0.7 : code >= 45 ? 0.85 : 0
    readonly property real rain: ({
        51: 0.2, 53: 0.3, 55: 0.4, 56: 0.25, 57: 0.4, 61: 0.35, 63: 0.6, 65: 1, 66: 0.4, 67: 0.8,
        80: 0.4, 81: 0.65, 82: 1, 95: 0.8, 96: 0.9, 99: 1
    })[code] ?? 0
    readonly property real snow: ({ 71: 0.35, 73: 0.6, 75: 1, 77: 0.4, 85: 0.5, 86: 1 })[code] ?? 0

    // --- Sun and moon ---
    property real drift: 0        // how far the clouds have travelled, in cells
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
    function place(t, downLength, upLength) {
        const tNight = t > 1 ? (t - 1) * upLength / downLength : 0;
        const alt = t <= 1 ? Math.sin(Math.PI * t) : -Math.sin(Math.PI * Math.min(1, tNight));
        const x = t <= 1 ? t : tNight < 0.5 ? 1 : 0;
        return { alt: alt, x: 0.06 + 0.88 * x, y: 0.865 - 0.735 * alt };
    }
    readonly property var sun: {
        if (!cfg.dayNight) return { alt: -1, x: 0.5, y: 2 };
        const since = (minutes - sunrise + 1440) % 1440;
        return place(since / dayLength, 1440 - dayLength, dayLength);
    }
    // 0 new, 0.25 first quarter, 0.5 full. Counted from the new moon of 2000-01-06 18:14 UTC.
    readonly property real moonPhase: ((now.getTime() / 86400000 - 10962.7597) / 29.530588853) % 1
    readonly property var moon: {
        // Crosses the sky later than the sun by its phase; a full moon is up for about the length of the night
        const up = 720 + (dayLength - 720) * Math.cos(2 * Math.PI * moonPhase);
        const rise = (sunrise + sunset) / 2 + moonPhase * 1440 - up / 2;
        const since = ((minutes - rise) % 1440 + 1440) % 1440;
        return place(since / up, 1440 - up, up);
    }

    Timer {
        interval: 5000
        repeat: true
        triggeredOnStart: true
        running: root.players > 0 && root.previewDays < 0
        onTriggered: root.now = new Date()
    }
    IpcHandler {
        target: "wallpaper"
        // Plays the next 24 hours in `seconds`, then returns to the real time
        function previewDay(seconds: int): void {
            root.previewLength = Math.max(5, seconds);
            root.previewDays = 0;
        }
        function state(): string {
            return JSON.stringify({ time: root.now.toString(), sunrise: root.sunrise, sunset: root.sunset, sun: root.sun, moon: root.moon,
                moonPhase: root.moonPhase, windKmh: root.windKmh, gust: root.gust, phase: root.phase, cloud: root.cloud, rain: root.rain, players: root.players });
        }
    }

    function nextGust() {
        const r = Math.random();
        // Mostly lulls and light air, sometimes a real gust
        gustTarget = r < 0.35 ? 0.25 + Math.random() * 0.25
                   : r < 0.8 ? 0.6 + Math.random() * 0.5
                   : 1.4 + Math.random() * 0.8;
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
        interval: 50
        repeat: true
        running: root.players > 0
        onRunningChanged: last = 0
        onTriggered: {
            const now = Date.now();
            const dt = last > 0 ? Math.min(0.2, (now - last) / 1000) : 0;
            last = now;
            root.gust += (root.gustTarget - root.gust) * Math.min(1, dt * root.easing);
            root.phase = (root.phase + dt * 20 * root.base * root.gust) % 1e6;
            root.drift = (root.drift + dt * (0.3 + root.windKmh * 0.05) * (0.6 + 0.4 * root.gust)) % 100000;
            if (root.previewDays >= 0) {
                root.previewDays += dt / root.previewLength;
                if (root.previewDays >= 1) root.previewDays = -1;
                root.now = new Date(now + Math.max(0, root.previewDays) * 86400000);
            }
            root.fallTime = (root.fallTime + dt) % 3600;
        }
    }
}
