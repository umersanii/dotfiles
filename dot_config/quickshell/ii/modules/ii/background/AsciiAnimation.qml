import QtQuick

// Plays a pre-baked ASCII animation. A wallpaper `dir/name.png` is animated when
// `dir/.name.anim/` exists, holding meta.json, glyph/color/glow sheets and an atlas.
Item {
    id: root

    required property string directory
    required property var meta
    readonly property bool ready: [glyphImage, colorImage, glowImage, atlasImage].every(i => i.status === Image.Ready)
    property int frame: 0

    component Sheet: Image {
        required property string name
        source: "file://" + root.directory + "/" + name + ".png"
        visible: false
        asynchronous: true
        smooth: false
    }
    Sheet { id: glyphImage; name: "glyph" }
    Sheet { id: colorImage; name: "color" }
    Sheet { id: glowImage; name: "glow" }
    Sheet { id: atlasImage; name: "atlas"; smooth: true; mipmap: true }

    ShaderEffect {
        anchors.fill: parent
        visible: root.ready
        property var glyphSheet: glyphImage
        property var colorSheet: colorImage
        property var glowSheet: glowImage
        property var atlas: atlasImage
        property real frame: root.frame
        property real glyphs: root.meta.glyphs
        property vector2d grid: Qt.vector2d(root.meta.cols, root.meta.rows)
        property vector2d tiles: Qt.vector2d(root.meta.tilesX, root.meta.tilesY)
        fragmentShader: Qt.resolvedUrl("shaders/ascii-anim.frag.qsb")
    }

    // Wall-clock based, so all monitors show the same frame
    Timer {
        interval: Math.round(1000 / root.meta.fps)
        repeat: true
        running: root.visible && root.ready
        onTriggered: root.frame = Math.floor(Date.now() / 1000 * root.meta.fps) % root.meta.frames
    }
}
