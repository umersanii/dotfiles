import QtQuick
import Quickshell
import qs.modules.common

// Live ASCII rendering of the wallpaper (see shaders/ascii.frag).
// Settings: Config.options.background.ascii. An optional subject mask
// (maskPath, white = subject; scripts/ascii/make_mask.py) makes the subject
// a dense bright field on a faint background.
ShaderEffect {
    id: root

    required property string imageSource
    readonly property var cfg: Config.options.background.ascii

    property real time: 0
    property vector2d resolution: Qt.vector2d(width, height)
    property vector2d cellSize: Qt.vector2d(cfg.cellWidth, cfg.cellHeight)
    property real wind: cfg.wind
    property real brightness: cfg.brightness
    property real background: cfg.background
    property real hasMask: (cfg.maskPath !== "" && maskImage.status === Image.Ready) ? 1 : 0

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
    property var mask: Image {
        id: maskImage
        // Fall back to the atlas so the sampler always has a texture
        source: root.cfg.maskPath !== "" ? root.cfg.maskPath : Quickshell.shellPath("assets/images/ascii-atlas.png")
        visible: false
        smooth: true
        asynchronous: true
        sourceSize: Qt.size(root.width / root.cfg.cellWidth * 2, root.height / root.cfg.cellHeight * 2)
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
