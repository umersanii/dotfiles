import QtQuick
import Quickshell
import qs.modules.common

// Live ASCII rendering of the wallpaper (see shaders/ascii.frag).
// Settings: Config.options.background.ascii
ShaderEffect {
    id: root

    required property string imageSource
    readonly property var cfg: Config.options.background.ascii

    property real time: 0
    property vector2d resolution: Qt.vector2d(width, height)
    property vector2d cellSize: Qt.vector2d(cfg.cellWidth, cfg.cellHeight)
    property real glyphCount: 24
    property real wind: cfg.wind
    property real rain: cfg.rain ? 1 : 0
    property real brightness: cfg.brightness

    property var source: Image {
        source: root.imageSource
        visible: false
        smooth: true
        asynchronous: true
        sourceSize: Qt.size(root.width / root.cfg.cellWidth * 2, root.height / root.cfg.cellHeight * 2)
    }
    property var atlas: Image {
        source: Quickshell.shellPath("assets/images/ascii-atlas.png")
        visible: false
        smooth: true
        mipmap: true
    }

    fragmentShader: Qt.resolvedUrl("shaders/ascii.frag.qsb")

    Timer {
        readonly property real start: Date.now()
        interval: Math.round(1000 / root.cfg.fps)
        repeat: true
        running: root.visible
        onTriggered: root.time = ((Date.now() - start) / 1000) % 10000
    }
}
