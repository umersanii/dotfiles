import QtQuick
import Quickshell
import qs.modules.common

// Live ASCII rendering of the wallpaper. Settings: Config.options.background.ascii
// Pass 1 (shaders/ascii-cells.frag) runs once per character cell and picks the
// glyph by shape-vector matching; pass 2 (shaders/ascii.frag) draws the glyphs.
Item {
    id: root

    required property string imageSource
    readonly property var cfg: Config.options.background.ascii
    readonly property int gridW: Math.ceil(width / cfg.cellWidth)
    readonly property int gridH: Math.ceil(height / cfg.cellHeight)
    property real time: 0

    Image {
        id: sourceImage
        source: root.imageSource
        visible: false
        smooth: true
        asynchronous: true
        // ~6 source pixels per cell width: enough detail for the sampling circles
        sourceSize: Qt.size(root.gridW * 6, root.gridH * 6 * root.cfg.cellHeight / root.cfg.cellWidth)
    }
    Image {
        id: vectorImage
        source: Quickshell.shellPath("assets/images/ascii-vectors.png")
        visible: false
        smooth: false
    }
    Image {
        id: atlasImage
        source: Quickshell.shellPath("assets/images/ascii-atlas.png")
        visible: false
        smooth: true
        mipmap: true
    }

    // Pass 1: one fragment per cell
    ShaderEffect {
        id: cellPass
        width: root.gridW
        height: root.gridH
        property var source: sourceImage
        property var vectors: vectorImage
        property real time: root.time
        property vector2d grid: Qt.vector2d(root.gridW, root.gridH)
        property real cellAspect: root.cfg.cellWidth / root.cfg.cellHeight
        property real wind: root.cfg.wind
        property real rain: root.cfg.rain ? 1 : 0
        property real contrast: root.cfg.contrast
        property real edgeContrast: root.cfg.edgeContrast
        property real invert: root.cfg.invert ? 1 : 0
        fragmentShader: Qt.resolvedUrl("shaders/ascii-cells.frag.qsb")
    }
    ShaderEffectSource {
        id: cellTexture
        sourceItem: cellPass
        hideSource: true
        smooth: false
        textureSize: Qt.size(root.gridW, root.gridH)
        visible: false
    }

    // Pass 2: draw glyphs
    ShaderEffect {
        anchors.fill: parent
        property var cells: cellTexture
        property var atlas: atlasImage
        property vector2d grid: Qt.vector2d(root.gridW, root.gridH)
        property real brightness: root.cfg.brightness
        fragmentShader: Qt.resolvedUrl("shaders/ascii.frag.qsb")
    }

    Timer {
        readonly property real start: Date.now()
        interval: Math.round(1000 / root.cfg.fps)
        repeat: true
        running: root.visible
        onTriggered: root.time = ((Date.now() - start) / 1000) % 10000
    }
}
