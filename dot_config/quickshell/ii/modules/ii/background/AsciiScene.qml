import QtQuick

// Everything the wallpaper's shaders need to know, handed on from AsciiAnimation.qml.
ShaderEffect {
    required property var from // the AsciiAnimation
    property var glyphSheet
    property var colorSheet
    property var glowSheet
    property var atlas
    property real phase: from.phase % from.meta.frames
    property real crownPhase: (from.phase * from.crownMotion) % from.meta.frames
    property real frames: from.meta.frames
    property real fallTime: from.fallTime
    property real rain: from.rain
    property real snow: from.snow
    property real cloud: from.cloud
    property real slant: from.slant
    property real drift: from.drift
    property real scene: from.scene
    property real leafAmount: from.leafAmount
    property color leafColor: from.leafColor
    property color leafShade: from.leafShade
    property real fog: from.fog
    property real hail: from.hail
    property real snowCover: from.snowCover
    property real heat: from.heat
    property real flash: from.flash
    property real boltSeed: from.boltSeed
    property real sunAlt: from.sunAlt
    property point sun: from.sun
    property real moonAlt: from.moonAlt
    property point moon: from.moon
    property real moonPhase: from.moonPhase
    property point pan: from.pan
    property real lean: from.lean
    property real birds: from.birds
    property real flee: from.flee
    property real beat: from.beat
    property real push: from.push
    property real wordNow: from.wordNow
    property real wordAge: from.wordAge
    property real wordOld: from.wordOld
    property real wordGone: from.wordGone
    property vector2d wordTiles: Qt.vector2d(from.wordTiles.x, from.wordTiles.y)
    property vector4d sung: from.sung
    property real sungAge: from.sungAge
    property color wordTint: from.wordTint
    property real beatPower: from.beatPower
    property real glyphs: from.meta.glyphs
    property vector2d grid: Qt.vector2d(from.meta.cols, from.meta.rows)
    property vector2d tiles: Qt.vector2d(from.meta.tilesX, from.meta.tilesY)
}
