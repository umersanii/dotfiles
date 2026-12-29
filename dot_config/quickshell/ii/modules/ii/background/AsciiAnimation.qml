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
    // Words of the song: a sheet of tiles made by wallpaper-lyrics.py, one tile per line
    property string wordSheet: ""
    property point wordTiles: Qt.point(1, 1)
    property int wordNow: -1 // tile on show, and for how many seconds
    property real wordAge: 0
    property int wordOld: -1 // tile blowing away
    property real wordGone: 0
    property vector4d sung: Qt.vector4d(-1, -1, -1, -1) // the word sung now (from, to in reading order) and the one before
    property real sungAge: 0 // seconds
    property color wordTint: "white"
    property real beatPower: 1 // 0..1, strength of the last beat
    property real lean: 0 // -1 moonrise .. 1 moonset: the meadow shifts against the sky
    property point pan: Qt.point(0, 0) // viewpoint, -1..1: near things move more than far ones

    // Weather fades in and out instead of switching
    Behavior on rain { NumberAnimation { duration: 4000 } }
    Behavior on snow { NumberAnimation { duration: 4000 } }
    Behavior on leafAmount { NumberAnimation { duration: 4000 } }
    Behavior on leafColor { ColorAnimation { duration: 4000 } }
    Behavior on leafShade { ColorAnimation { duration: 4000 } }
    Behavior on wordTint { ColorAnimation { duration: 1500 } }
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

    Image {
        id: wordImage
        source: root.wordSheet === "" ? "" : "file://" + root.wordSheet
        visible: false
        asynchronous: true
        smooth: false
        cache: false
    }
    Image {
        id: letterImage
        source: root.wordSheet === "" ? "" : Qt.resolvedUrl("ascii-lyrics-letters.png")
        visible: false
        asynchronous: true
        mipmap: true
    }
    readonly property bool wordsReady: wordImage.status === Image.Ready && letterImage.status === Image.Ready

    // Rays and the shade inside the crown are blurry anyway. They cost most by far, so they are
    // drawn at a quarter of the resolution and not on every step, then stretched over the picture.
    AsciiScene {
        from: root; glyphSheet: glyphImage; colorSheet: colorImage; glowSheet: glowImage; atlas: atlasImage
        id: softPass
        width: parent.width
        height: parent.height
        visible: false
        fragmentShader: Qt.resolvedUrl("shaders/ascii-cloudbank-soft.frag.qsb")
    }
    ShaderEffectSource {
        id: softPicture
        sourceItem: softPass
        width: parent.width
        height: parent.height
        visible: false
        live: false // each update makes Qt draw the window twice, so not on every step
        smooth: true
        format: ShaderEffectSource.RGBA16F
        textureSize: Qt.size(Math.ceil(width * Screen.devicePixelRatio / 4), Math.ceil(height * Screen.devicePixelRatio / 4))
    }
    property int step: 0
    onFallTimeChanged: {
        // Keeps up with a swaying tree, and with notes: they fly in time with the music
        if (step++ % (push > 0.02 || birds > 0 || wordOld >= 0 || wordNow >= 0 ? 2 : 4) === 0) refresh();
    }
    onSceneChanged: refresh()
    onReadyChanged: refresh()
    function refresh() {
        softPicture.scheduleUpdate(); // only the meadow uses it, elsewhere it is empty
        smallPicture.scheduleUpdate();
        brightPicture.scheduleUpdate();
    }

    AsciiScene {
        from: root; glyphSheet: glyphImage; colorSheet: colorImage; glowSheet: glowImage; atlas: atlasImage
        id: picture
        anchors.fill: parent
        visible: root.ready
        property var soft: softPicture
        property var words: wordImage
        property var letters: letterImage
        wordNow: root.wordsReady ? root.wordNow : -1
        wordOld: root.wordsReady ? root.wordOld : -1
        fragmentShader: Qt.resolvedUrl("shaders/ascii-karaoke.frag.qsb")
    }

    // Bloom: the bright parts of a small copy of the picture, blurred and added as light.
    // Sizes are fixed, so the glow is as wide on every screen, measured in characters.
    property real bloom: 1
    ShaderEffectSource {
        id: smallPicture
        sourceItem: picture
        visible: false
        live: false
        smooth: true
        mipmap: true // its surroundings, for the pass below
        textureSize: Qt.size(640, 400)
    }
    ShaderEffect {
        id: brightPass
        width: 320
        height: 200
        visible: false
        property var picture: smallPicture
        property var soft: softPicture
        fragmentShader: Qt.resolvedUrl("shaders/ascii-bloom-bright.frag.qsb")
    }
    ShaderEffectSource {
        id: brightPicture
        sourceItem: brightPass
        visible: false
        live: false
        smooth: true
        mipmap: true // the blur
        format: ShaderEffectSource.RGBA16F
        textureSize: Qt.size(320, 200)
    }
    ShaderEffect {
        anchors.fill: parent
        visible: root.ready && root.bloom > 0
        property var bright: brightPicture
        property var soft: softPicture
        property real strength: root.bloom
        fragmentShader: Qt.resolvedUrl("shaders/ascii-bloom.frag.qsb")
    }
}
