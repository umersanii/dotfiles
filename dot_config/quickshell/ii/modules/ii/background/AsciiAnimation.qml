import QtQuick

// Plays a pre-baked ASCII animation. A wallpaper `dir/name.png` is animated when
// `dir/.name.anim/` exists, holding meta.json, glyph/color/glow sheets and an atlas.
// Motion and weather come from the WallpaperWind service (bound in Background.qml).
Item {
    id: root

    required property string directory
    required property var meta
    readonly property bool ready: [glyphImage, colorImage, glowImage, atlasImage].every(i => i.status === Image.Ready)
    property real phase: 0    // position in frames, fractional
    property real crownMotion: 1 // pace of the leaves on the tree, relative to falling ones
    property real fallTime: 0
    property real rain: 0
    property real snow: 0
    property real cloud: 0
    property real slant: 0
    property real drift: 0
    property real push: 0 // 0..1, strong wind: the crown leans and leaves stream away
    property real scene: 0 // 0 meadow, 1 lake, 2 giant, 3 island
    property real leafAmount: 0
    property color leafColor: "#ffd159"
    property color leafShade: "#b5702a"
    property real fog: 0
    property real hail: 0
    property real snowCover: 0
    property real heat: 0
    property real flash: 0
    property real boltSeed: 0
    // Sun and moon: altitude -1..1 (0 = horizon), position as a fraction of the picture
    property real sunAlt: -1
    property point sun: Qt.point(0.5, 2)
    property real moonAlt: -1
    property point moon: Qt.point(0.5, 2)
    property real moonPhase: 0
    property real birds: 0 // seconds since the birds came with the music
    property real flee: 0 // seconds since the music stopped and startled them
    property real beat: 1000 // seconds since the last beat of the music
    property real lean: 0 // -1 moonrise .. 1 moonset: the meadow shifts against the sky
    property point pan: Qt.point(0, 0) // viewpoint, -1..1: near things move more than far ones

    // Weather fades in and out instead of switching
    Behavior on rain { NumberAnimation { duration: 4000 } }
    Behavior on snow { NumberAnimation { duration: 4000 } }
    Behavior on leafAmount { NumberAnimation { duration: 4000 } }
    Behavior on leafColor { ColorAnimation { duration: 4000 } }
    Behavior on leafShade { ColorAnimation { duration: 4000 } }
    Behavior on fog { NumberAnimation { duration: 4000 } }
    Behavior on hail { NumberAnimation { duration: 4000 } }
    Behavior on heat { NumberAnimation { duration: 4000 } }
    Behavior on snowCover { NumberAnimation { duration: 12000 } }
    Behavior on cloud { NumberAnimation { duration: 4000 } }

    component Sheet: Image {
        required property string name
        source: "file://" + root.directory + "/" + name + ".png?v=" + (root.meta.version ?? 0) // new sheets get past the image cache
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
        property real phase: root.phase % root.meta.frames
        property real crownPhase: (root.phase * root.crownMotion) % root.meta.frames
        property real frames: root.meta.frames
        property real fallTime: root.fallTime
        property real rain: root.rain
        property real snow: root.snow
        property real cloud: root.cloud
        property real slant: root.slant
        property real drift: root.drift
        property real scene: root.scene
        property real leafAmount: root.leafAmount
        property color leafColor: root.leafColor
        property color leafShade: root.leafShade
        property real fog: root.fog
        property real hail: root.hail
        property real snowCover: root.snowCover
        property real heat: root.heat
        property real flash: root.flash
        property real boltSeed: root.boltSeed
        property real sunAlt: root.sunAlt
        property point sun: root.sun
        property real moonAlt: root.moonAlt
        property point moon: root.moon
        property real moonPhase: root.moonPhase
        property point pan: root.pan
        property real lean: root.lean
        property real birds: root.birds
        property real flee: root.flee
        property real beat: root.beat
        property real push: root.push
        property real glyphs: root.meta.glyphs
        property vector2d grid: Qt.vector2d(root.meta.cols, root.meta.rows)
        property vector2d tiles: Qt.vector2d(root.meta.tilesX, root.meta.tilesY)
        fragmentShader: Qt.resolvedUrl("shaders/ascii-startled.frag.qsb")
    }
}
