pragma Singleton
pragma ComponentBehavior: Bound

import qs.modules.common
import Quickshell
import QtQuick

// Weather-driven motion for animated ASCII wallpapers. One shared clock, so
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
    readonly property real cloud: code === 2 ? 0.35 : code === 3 ? 0.7 : code >= 45 ? 0.85 : 0
    readonly property real rain: ({
        51: 0.2, 53: 0.3, 55: 0.4, 56: 0.25, 57: 0.4, 61: 0.35, 63: 0.6, 65: 1, 66: 0.4, 67: 0.8,
        80: 0.4, 81: 0.65, 82: 1, 95: 0.8, 96: 0.9, 99: 1
    })[code] ?? 0
    readonly property real snow: ({ 71: 0.35, 73: 0.6, 75: 1, 77: 0.4, 85: 0.5, 86: 1 })[code] ?? 0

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
            root.fallTime = (root.fallTime + dt) % 3600;
        }
    }
}
