#version 440
// Pre-baked ASCII animation placed in a live scene: sky, sun, moon, clouds, rain, snow, fog, storms.
// Every animation frame is a grid of characters stored as a tile in three sprite
// sheets (glyph index, colour, half-resolution glow). The scene is drawn with the
// same characters and only in cells the animation leaves open, so it sits behind.
// Compile: /usr/lib/qt6/bin/qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o ascii-karaoke.frag.qsb ascii-karaoke.frag
// Quickshell caches shaders by file name until it restarts: rename this file to see edits.

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    float phase;     // animation position in frames, fractional
    float frames;
    float fallTime;  // seconds, drives rain, snow and sun rays
    float rain;      // 0..1
    float snow;      // 0..1
    float cloud;     // 0..1 cover
    float slant;     // rain drift, cells sideways per row
    float drift;     // cloud travel, in cells
    float sunAlt;    // -1..1, 0 = horizon
    float moonPhase; // 0 new, 0.5 full, 1 new
    float moonAlt;
    float glyphs;
    float fog;       // 0..1
    float hail;      // 0..1
    float snowCover; // 0..1, snow or frost lying on tree and ground
    float heat;      // 0..1
    float flash;     // 0..1, lightning
    float boltSeed;  // changes with every strike; its position and shape
    float scene;      // 0 meadow, 1 mirror lake, 2 giant, 3 island with waterfalls
    float leafAmount; // 0 = the clip's own gold, 1 = fully recoloured
    vec4 leafColor;   // sunlit leaves
    vec4 leafShade;   // leaves in shadow
    vec2 sun;        // centre, fraction of the grid
    vec2 moon;
    vec2 grid;       // cells across, down
    vec2 tiles;      // frames across, down in the sheets
    vec2 pan;        // viewpoint, -1..1
    float crownPhase; // like phase, but slower: leaves on the tree move less than falling ones
    float lean;      // -1..1, where the moon is on its way; the meadow is seen from that side
    float push;      // 0..1, how hard the wind leans on the tree: 0 below a fresh breeze
    float birds;     // seconds since the birds came with the music
    float flee;      // seconds since the music stopped and startled them, 0 while it plays
    float beat;      // seconds since the last beat of the music
    float wordNow;   // tile with the words that are sung now, -1 = none
    float wordAge;   // seconds since they came
    float wordOld;   // tile with the words before, while they blow away, -1 = none
    float wordGone;  // seconds since they came loose
    vec2 wordTiles;  // tiles across, down in the sheet with words
    vec4 sung;       // where in the line the word is that is sung now (from, to), and the one before
    float sungAge;   // seconds since it began
    vec4 wordTint;   // colour of the theme
    float beatPower; // 0..1, strength of the last beat
};

layout(binding = 1) uniform sampler2D glyphSheet;
layout(binding = 2) uniform sampler2D colorSheet;
layout(binding = 3) uniform sampler2D glowSheet;
layout(binding = 4) uniform sampler2D atlas;
layout(binding = 5) uniform sampler2D soft; // ascii-cloudbank-soft.frag: light in the air, depth inside the tree

layout(binding = 6) uniform sampler2D words;   // r character, g place in reading order, b room around the letters
layout(binding = 7) uniform sampler2D letters; // the characters they are made of, see wallpaper-lyrics.py
const float LETTERS = 76.0;
const float WORD_ROWS = 34.0;

// Glyph indices in the atlas
const float DOT = 0.0;
const float COLON = 1.0;
const float DASH = 2.0;
const float TILDE = 3.0;
const float STAR = 4.0;
const float PLUS = 5.0;
const float SLASH = 6.0;
const float BACKSLASH = 7.0;
const float PIPE = 8.0;
const float X = 14.0;
const float O = 18.0;
const float ZERO = 27.0;
const float EIGHT = 28.0;
const float PERCENT = 29.0;
const float HASH = 30.0;
const float NONE = 255.0;

const float HORIZON = 0.865; // fraction of height, meadow
const vec2 CROWN = vec2(0.54, 0.51); // centre and radii of the crown, fractions of the clip
const vec2 CROWN_R = vec2(0.34, 0.33);
const float V = 13.0;
const float ASPECT = 0.6667; // cell width / height
const float SUN_R = 5.0;     // radii in rows
const float MOON_R = 4.6;

// Layout of the water scenes, in rows and columns of the grid
vec2 base() { return scene < 1.5 ? vec2(120.0, 71.0) : scene < 2.5 ? vec2(120.0, 85.0) : vec2(120.0, 71.0); }
float zoom() { return scene < 1.5 ? 1.2 : scene < 2.5 ? 1.48 : 1.5; }
float horizonRow() { return scene < 0.5 ? HORIZON * grid.y : scene < 1.5 ? 68.0 : scene < 2.5 ? 79.0 : 75.0; }
float shoreRow() { return scene < 1.5 ? 74.0 : scene < 2.5 ? 88.0 : 84.0; } // where the island meets the water

// Parallax of the meadow: the nearer something is, the further it slides away from the moon.
// The sky stays, clouds move a little, the tree more, and the ground most towards the viewer.
// In strong wind the tree also bends to the left, more towards its top, and sways there.
float slideAt(float row) {
    if (scene > 0.5) return 0.0;
    float high = clamp((HORIZON * grid.y - floor(row) - 3.0) / 66.0, 0.0, 1.2); // 0 at the foot, 1 near the top
    float bend = push * pow(high, 1.1) * (10.0 + 1.3 * sin(fallTime * 1.5 - high * 1.8) + 0.6 * sin(fallTime * 2.7 - high * 3.0));
    return bend + lean * (4.0 + 5.0 * max(0.0, floor(row) + 0.5 - HORIZON * grid.y) / (grid.y * (1.0 - HORIZON)));
}

// Column of the clip seen at a point of the meadow. On top of the slide, strong wind throws the
// hanging leaves sideways, their tips furthest, and sends waves through the crown; the trunk
// stands. These shifts are whole cells, so letters keep their shape.
float treeX(vec2 at) {
    float x = at.x + slideAt(at.y);
    if (scene > 0.5 || push < 0.001) return x;
    float row = floor(at.y);
    float c = floor(x) + 0.5;
    float side = c - 129.0;
    float loose = side < 0.0 ? smoothstep(9.0, 50.0, -side) : smoothstep(9.0, 30.0, side);
    float low = clamp((row - 58.0) / 24.0, 0.0, 1.0);
    float hang = 20.0 * pow(low, 1.4) * (1.0 - smoothstep(83.0, 86.5, row)) * loose;
    hang *= 1.0 + 0.15 * sin(fallTime * 2.1 - low * 2.5 + c * 0.05);
    float wave = 1.4 * sin(c * 0.07 + row * 0.10 - fallTime * 1.6) * (1.0 - smoothstep(50.0, 74.0, row));
    return x + floor(push * (hang + wave) + 0.5);
}

// Position in the baked animation shown at a position on screen. The trunk's foot is at (129, 86).
vec2 toSource(vec2 p) {
    if (scene < 0.5) { // the ground goes on, mirrored, past the edges of the clip
        p.x = abs(p.x);
        if (p.x > grid.x) p.x = 2.0 * grid.x - p.x;
        return p;
    }
    p -= base();
    if (scene > 2.5) {
        // Full height, a wider crown, and a trunk that swells towards the ground
        p.y = p.y / 1.22 + 86.0; // the whole crown fits under the top edge
        float swell = 1.0 + 0.85 * smoothstep(54.0, 84.0, p.y);
        float ax = abs(p.x);
        ax = ax < 22.0 ? ax / swell : ax - 22.0 + 22.0 / swell; // only the trunk, not the branch tips
        p.x = sign(p.x) * ax / 1.55 + 129.0;
    } else {
        p = p / zoom() + vec2(129.0, 86.0);
    }
    p.x = abs(p.x);
    if (p.x > grid.x) p.x = 2.0 * grid.x - p.x;
    return p;
}

vec2 sheetUv(vec2 cell, vec2 size, float frame) {
    vec2 tile = vec2(mod(frame, tiles.x), floor(frame / tiles.x + 0.0001));
    return (tile + (clamp(cell, vec2(0.0), size - 1.0) + 0.5) / size) / tiles;
}

float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = p - i;
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

vec4 wordAt(vec2 cell, float tile) {
    if (tile < -0.5 || cell.x < 0.0 || cell.y < 0.0 || cell.x >= grid.x || cell.y >= WORD_ROWS) return vec4(1.0, 0.0, 0.0, 1.0);
    vec2 at = vec2(mod(tile, wordTiles.x), floor(tile / wordTiles.x + 0.0001));
    return texture(words, (at + (cell + 0.5) / vec2(grid.x, WORD_ROWS)) / wordTiles);
}

vec3 glowFrame(vec2 cell, float frame) {
    vec3 g = texture(glowSheet, sheetUv(cell, grid * 0.5, frame)).rgb;
    return g * g; // stored as sqrt for precision in the darks
}

// Position in the animation for a cell of the clip: the crown has its own, slower clock
float clockOf(vec2 cell) {
    vec2 e = (cell / grid - CROWN) / CROWN_R;
    return dot(e, e) < 1.15 ? crownPhase : phase;
}

vec3 glowAt(vec2 cell) {
    float now = clockOf(cell * 2.0);
    float f0 = floor(now);
    return mix(glowFrame(cell, f0), glowFrame(cell, mod(f0 + 1.0, frames)), now - f0);
}

// Each cell moves to the next frame at its own moment, so slow wind looks like
// drifting characters instead of a low frame rate
float frameOf(vec2 cell) {
    float now = clockOf(cell);
    float f0 = floor(now);
    return mod(f0 + step(hash(cell + 7.0), now - f0), frames);
}

float rawGlyph(vec2 cell) {
    return floor(texture(glyphSheet, sheetUv(cell, grid, frameOf(cell))).r * 255.0 + 0.5);
}

float glyphAt(vec2 at) {
    vec2 cell = floor(toSource(at + 0.5));
    float i = rawGlyph(cell);
    if (scene > 0.5) {
        // The meadow's ground gives way to the island; only the trunk continues
        if (cell.y > 81.0 && (abs(cell.x - 129.0) > 8.0 || i < SLASH || i > V || cell.y > 88.0)) return NONE;
        if (cell.y < 0.0) return NONE;
        // Single stars and falling leaves stay single when enlarged
        if (zoom() > 1.0 && i < glyphs - 0.5 && (floor(toSource(at - vec2(0.5, -0.5))) == cell || floor(toSource(at + vec2(0.5, -0.5))) == cell)) {
            float around = 0.0;
            for (int k = 0; k < 4; k++) {
                float n = rawGlyph(cell + (k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(-1.0, 0.0) : k == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0)));
                around += n < glyphs - 0.5 && n > PLUS ? 1.0 : 0.0;
            }
            if (i <= PLUS || around < 1.5) return NONE;
        }
        // Enlarging repeats cells: give the copies letters of their own
        if (i > 14.5 && i < glyphs - 0.5 && zoom() > 1.0) i = 15.0 + floor(hash(at + i * 3.0) * 12.0);
    }
    return i;
}

float solid(vec2 cell) { // 1 for leaves, bark and ground, 0 for sky and stars
    float i = glyphAt(cell);
    return (i > glyphs - 0.5 || i == DOT || i == STAR || i == PLUS) ? 0.0 : 1.0;
}

// Cheaper version for neighbours: may count a lone leaf as solid
float solidNearby(vec2 at) {
    if (scene < 2.5) return solid(at);
    vec2 cell = floor(toSource(at + 0.5));
    if (cell.y < 0.0) return 0.0;
    float i = rawGlyph(cell);
    if (cell.y > 81.0 && (abs(cell.x - 129.0) > 8.0 || i < SLASH || i > V || cell.y > 88.0)) return 0.0;
    return (i > glyphs - 0.5 || i <= DOT || i == STAR || i == PLUS) ? 0.0 : 1.0;
}

// How deep a point lies inside the tree: 0 at its outermost leaves and beyond, 1 well inside.
// Continuous, so the shade behind the leaves has no edge of its own.
float insideTree(vec2 at) {
    vec2 b = floor(at);
    float sum = 0.0;
    float total = 0.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        vec2 c = b + vec2(float(x), float(y));
        vec2 d = at - c - 0.5;
        float w = max(0.0, 1.0 - dot(d, d) / 6.25);
        sum += w * w * solidNearby(c);
        total += w * w;
    }
    return smoothstep(0.55, 0.98, sum / total);
}

float cloudAt(vec2 cell) {
    if (cloud < 0.005) return 0.0;
    vec2 p = vec2(cell.x - drift, cell.y * 1.9);
    float n = noise(p * 0.035) * 0.55 + noise(p * 0.085 + 17.0) * 0.3 + noise(p * 0.21 + 41.0) * 0.15;
    float edge = mix(0.78, 0.18, cloud);
    return smoothstep(edge, edge + 0.3, n) * smoothstep(0.0, 0.1, cloud)
        * (1.0 - 0.75 * smoothstep(0.66, 0.96, cell.y / grid.y));
}

float cloudGlyph(float d) {
    if (d < 0.12) return DOT;
    if (d < 0.25) return COLON;
    if (d < 0.38) return DASH;
    if (d < 0.50) return TILDE;
    if (d < 0.62) return X;
    if (d < 0.74) return O;
    if (d < 0.86) return ZERO;
    return EIGHT;
}

// Moves gold to the chosen leaf colour. Keeps brightness and white highlights.
vec3 recolor(vec3 c, float amount) {
    float top = max(c.r, max(c.g, c.b));
    if (top < 0.004) return c;
    float strength = clamp((top - min(c.r, min(c.g, c.b))) / top / 0.62, 0.0, 1.0);
    vec3 target = mix(leafShade.rgb, leafColor.rgb, smoothstep(0.58, 0.86, c.g / max(c.r, 0.004)));
    return mix(c, top * mix(vec3(1.0), target, strength), amount);
}

float windOf() { return slant * 50.0; } // km/h

// Column of the lightning bolt in a given row
float boltX(float row) {
    float x = (0.08 + 0.84 * hash(vec2(boltSeed, 1.7))) * grid.x;
    return x + (noise(vec2(row * 0.16, boltSeed)) - 0.5) * 26.0 + (noise(vec2(row * 0.6, boltSeed + 5.0)) - 0.5) * 7.0;
}

// Island: 0 outside, otherwise rows below its surface + 1
float landAt(vec2 c) {
    float dx = c.x - base().x;
    float shore = shoreRow();
    if (scene < 0.5 || c.y >= shore) return 0.0;
    float rough = noise(vec2(c.x * 0.22, scene)) * 1.6;
    float top;
    if (scene < 2.5) {
        float w = scene < 1.5 ? 40.0 : 74.0;
        top = shore - (scene < 1.5 ? 3.6 : 3.4) * (1.0 - dx * dx / (w * w)) + rough - 0.8;
    } else {
        // Boulders stepping down to the water in ledges
        float out1 = max(0.0, abs(dx) - 24.0);
        float drop = out1 * 0.235 + (noise(vec2(dx * 0.10, 6.0)) - 0.5) * min(out1 * 0.35, 5.5);
        float ledge = floor(drop / 3.0) * 3.0 + smoothstep(0.55, 1.0, fract(drop / 3.0)) * 3.0;
        top = 71.0 + mix(drop, ledge, 0.8) + (noise(vec2(dx * 0.45, 2.0)) - 0.5) * 1.4;
    }
    return c.y >= top ? c.y - top + 1.0 : 0.0;
}

float ridge(float x) { // height of the far mountains, in rows
    float amp = scene < 1.5 ? 11.0 : scene < 2.5 ? 8.0 : 13.0;
    return amp * (0.15 + 0.6 * noise(vec2(x * 0.028, scene * 7.0)) + 0.25 * noise(vec2(x * 0.09, 3.0)) + 0.06 * noise(vec2(x * 0.4, 5.0)));
}

// Waterfalls of the island: 0 outside, 1 in the middle of a stream. They wander and widen on the way down.
float fallAt(vec2 c) {
    if (scene < 2.5) return 0.0;
    float dx = c.x - base().x;
    float f = 0.0;
    for (int i = 0; i < 4; i++) {
        float n = float(i);
        float x = i == 0 ? -47.0 : i == 1 ? 38.0 : i == 2 ? -27.0 : 58.0;
        float w = i == 0 ? 4.6 : i == 1 ? 3.4 : i == 2 ? 1.6 : 1.8;
        w *= 0.5 + 0.055 * max(0.0, c.y - 71.0);
        x += (noise(vec2(floor(c.y / 3.0) * 0.9, n * 5.0)) - 0.5) * 3.5;
        f = max(f, 1.0 - abs(dx - x) / (w + 0.5));
    }
    return clamp(f, 0.0, 1.0);
}

float rockHeight(vec2 c) {
    return noise(c * vec2(0.085, 0.19) + 3.0) * 0.60 + noise(c * vec2(0.21, 0.42) + 11.0) * 0.30 + noise(c * vec2(0.55, 0.9)) * 0.10;
}

// Roots of the island tree. x: 0 outside, 1 on the crown of a root, y: columns moved per row, z: distance along it
vec3 rootAt(vec2 c) {
    float dx = c.x - base().x;
    float t = (c.y - 60.0) / 25.0;
    if (scene < 2.5 || t < 0.0 || t > 1.15 || abs(dx) > 26.0 + 64.0 * t * t) return vec3(0.0);
    vec3 hit = vec3(0.0);
    for (int i = 0; i < 12; i++) {
        float n = float(i);
        float side = (n - 5.5) / 5.5 + (hash(vec2(n, 4.0)) - 0.5) * 0.12;
        float spread = side * abs(side) * 62.0 + side * 6.0;
        if (abs(dx - side * (7.0 + 7.0 * t) - spread * t * t) > 5.5 * t + 9.0) continue;
        float bend = (noise(vec2(t * 4.0, n * 7.0)) - 0.5) * 11.0 * t;
        float bend2 = (noise(vec2((t + 0.04) * 4.0, n * 7.0)) - 0.5) * 11.0 * (t + 0.04);
        float x = side * (7.0 + 7.0 * t) + spread * t * t + bend;
        float slope = side * (7.0 + 7.0 * (t + 0.04)) + spread * (t + 0.04) * (t + 0.04) + bend2 - x;
        float half1 = (3.3 - 2.1 * min(t, 1.0)) * (0.8 + 0.4 * hash(vec2(n, 8.0))) * smoothstep(-0.08, 0.30, t) + abs(slope) * 0.45;
        float on = 1.0 - abs(dx - x) / half1;
        if (on > hit.x) hit = vec3(on, slope + (dx - x) * 0.001, t);
    }
    return hit;
}

// --- Stars ---
float milkyWay(vec2 c) { // a faint, ragged band across the sky
    float d = (c.y - 6.0 - (grid.x - c.x) * 0.24) / 13.0;
    return exp(-d * d) * (0.35 + 0.9 * noise(c * vec2(0.045, 0.08) + 111.0));
}

// Brightness 0..1 of the star in a cell, 0 for none. Many faint ones, very few bright ones.
float starAt(vec2 c) {
    float s = hash(c + 101.0);
    if (s > 0.9978) return 0.80 + 0.20 * hash(c + 107.0);
    float share = 0.034 + 0.085 * milkyWay(c);
    if (s > share) return 0.0;
    float m = hash(c + 109.0);
    return 0.16 + 0.58 * m * m * m;
}

vec3 starColor(vec2 c) {
    float t = hash(c + 113.0);
    return t < 0.25 ? vec3(0.80, 0.88, 1.0) : t < 0.85 ? vec3(0.96, 0.97, 1.0) : vec3(1.0, 0.90, 0.76);
}

// Off the grid's centre lines, so the sky does not look like a table
vec2 starShift(vec2 c) { return (vec2(hash(c + 115.0), hash(c + 117.0)) - 0.5) * vec2(0.5, 0.6); }

// --- Depth planes of the island scene ---
float farRidge(float x) {
    return 19.0 * (0.12 + 0.62 * noise(vec2(x * 0.021, 51.0)) + 0.20 * noise(vec2(x * 0.07, 53.0)) + 0.07 * noise(vec2(x * 0.25, 57.0)));
}

float pineRidge(float x) { // wooded shore: hills with a jagged treeline
    float hill = 0.8 + 9.0 * noise(vec2(x * 0.030, 61.0)) * noise(vec2(x * 0.012, 63.0));
    float tree = 0.0;
    for (int i = 0; i < 2; i++) {
        float n0 = float(i) * 17.0;
        float t = x / (i == 0 ? 1.9 : 2.9) + n0;
        float n = floor(t);
        float k = hash(vec2(n, 65.0 + n0));
        float at = 0.35 + 0.3 * hash(vec2(n, 67.0 + n0));
        tree = max(tree, (k * k * 3.4 + 0.5) * max(0.0, 1.0 - abs(fract(t) - at) * 2.4));
    }
    return hill + tree;
}

// Small trees on islets far out: 0 outside, 1 leaves, 2 trunk, 3 rock. p.y counts rows above the horizon
vec2 isletAt(vec2 p) {
    for (int i = 0; i < 4; i++) {
        vec3 q = i == 0 ? vec3(31.0, 0.78, 1.0) : i == 1 ? vec3(212.0, 0.95, 2.0) : i == 2 ? vec3(181.0, 0.50, 3.0) : vec3(54.0, 0.42, 4.0);
        vec2 d = vec2((p.x - q.x) * ASPECT, p.y) / q.y;
        if (abs(d.x) > 8.0 || d.y < 0.0 || d.y > 13.0) continue;
        vec2 e = (d - vec2(0.0, 7.0)) / vec2(6.2, 4.6);
        e.y = e.y < 0.0 ? e.y * 1.9 : e.y;
        if (dot(e, e) < 0.72 + 0.5 * noise(d * 1.3 + q.z * 9.0)) return vec2(1.0, clamp(0.5 + 0.5 * e.y - 0.35 * e.x * (sun.x < 0.5 ? 1.0 : -1.0), 0.1, 1.0));
        if (abs(d.x) < 0.45 + 0.5 * max(0.0, 2.0 - d.y) && d.y < 6.0) return vec2(2.0, 0.5);
        if (d.y < 1.5 * (1.0 - d.x * d.x / 60.0) - 0.2) return vec2(3.0, 0.4);
    }
    return vec2(0.0);
}

// Things close to the camera, in their own larger cells: x glyph, y brightness, z 1 = leaf, 0 = rock and stems
vec3 nearAt(vec2 c, vec2 size) {
    vec3 none = vec3(NONE, 0.0, 0.0);
    float side0 = min(c.x, size.x - c.x);
    if (side0 > 31.0 || (c.y > 26.0 && c.y < size.y - 24.0)) return none;
    float r = hash(c + 91.0);
    float wind = sin(fallTime * 0.9 + c.x * 0.35) * (0.5 + 0.03 * windOf());
    // Boulders and reeds in the lower corners
    float edge = max(0.0, min(c.x, size.x - c.x)); // the plane slides past the screen's edge
    bool left = c.x < size.x * 0.5;
    float up = size.y - c.y;
    float bulk = (left ? 10.5 : 7.5) * (1.0 - pow(edge / (left ? 27.0 : 20.0), 1.7)) + (noise(vec2(c.x * 0.35, 71.0)) - 0.5) * 3.0;
    if (up < bulk) {
        float skin = bulk - up;
        float shade = noise(c * vec2(0.28, 0.5) + 73.0);
        if (skin < 1.2) return vec3(r < 0.55 ? TILDE : r < 0.8 ? DASH : 15.0 + floor(hash(c + 7.0) * 12.0), 0.60, 1.0);
        return vec3(shade < 0.36 ? NONE : shade < 0.5 ? COLON : shade < 0.62 ? SLASH : shade < 0.74 ? X : HASH, 0.20 + 0.45 * shade * exp(-skin * 0.16), 0.0);
    }
    for (int i = -2; i <= 2; i++) {
        float root = floor(c.x) + float(i);
        float e = min(root, size.x - root);
        float k = hash(vec2(root, 77.0));
        k = i == 0 ? k : k * 0.93;
        float tall = (left ? 19.0 : 15.0) * (0.45 + 0.65 * k) * (1.0 - e / (left ? 30.0 : 23.0));
        if (k < 0.38 || up > tall || tall < 3.0) continue;
        float t = up / tall;
        float bend = ((k - 0.5) * 3.0 + wind) * t * t;
        if (floor(root + bend) == floor(c.x)) {
            if (t > 0.86) return vec3(k > 0.7 ? 9.0 : COLON, 0.70, 1.0); // thin tips
            return vec3(bend > 1.0 ? SLASH : bend < -1.0 ? BACKSLASH : PIPE, 0.30 + 0.45 * t, 0.0);
        }
    }
    // A bough of a neighbouring tree hanging into the upper corners
    float ex = left ? c.x : size.x - c.x;
    float wide = left ? 11.0 : 17.0;
    if (ex < wide) {
        float bough = (left ? 2.5 : 4.5) + ex * 0.16 + (noise(vec2(c.x * 0.3, 81.0)) - 0.5) * 2.0;
        float strand = hash(vec2(floor(c.x + wind * 0.5 * smoothstep(bough, bough + 14.0, c.y)), 83.0));
        float hang = bough + 2.0 + (left ? 9.0 : 15.0) * strand * (1.0 - ex / wide);
        if (abs(c.y - bough) < 0.8) return vec3(left ? BACKSLASH : SLASH, 0.35, 0.0);
        if (c.y < bough && r > 0.25 && noise(c * 0.4 + 5.0) > 0.35) return vec3(15.0 + floor(r * 12.0), 0.55, 1.0);
        if (c.y > bough && c.y < hang && strand > 0.22 && r > 0.12) return vec3(15.0 + floor(hash(c + 3.0) * 12.0), 0.45 + 0.6 * (c.y - bough) / (hang - bough), 1.0);
    }
    return none;
}

// 1 where the tree or the island stands in the way of something falling, for a cell of the screen
float blocks(vec2 c) {
    if (c.y < 0.0) return 0.0;
    if (scene < 0.5) {
        if (c.y > HORIZON * grid.y - 2.0) return 0.0; // the ground is not above anything
        c.x = floor(treeX(c + 0.5));
    }
    return landAt(c) > 0.0 ? 1.0 : solidNearby(c);
}

// Is this cell sheltered? Follows the path of a drop back up; a single falling leaf gives no shelter.
bool sheltered(vec2 c, float lean1) {
    float hits = 0.0;
    for (int i = 1; i <= 44; i++) {
        float up = 2.0 * float(i);
        if (up > c.y) break;
        hits += blocks(vec2(floor(c.x + 0.5 + up * lean1), c.y - up));
        if (hits > 1.5) return true;
    }
    return false;
}

// The raindrop passing a cell. x: rows its head is past the cell, 99 without a drop; yz: which drop
vec3 dropAt(vec2 c) {
    float col = floor(c.x + c.y * slant);
    float k = hash(vec2(col, 3.0));
    float travel = c.y - fallTime * (28.0 + 14.0 * k) - k * 200.0;
    vec2 one = vec2(col, floor(travel / 26.0));
    return vec3(hash(one) < rain * (rain < 0.45 ? 1.6 : 0.55) ? 26.0 - mod(travel, 26.0) : 99.0, one);
}

// Row of the meadow a drop ends on: among the leaves on top, never down in the soil
float landingRow(vec2 one) {
    return floor(HORIZON * grid.y + 0.5 + 3.0 * pow(hash(one + 141.0), 1.5));
}

// What a cell shows of the drops bursting in and around it: a small crown that opens, then beads.
//            \   /     .   .
//    \+/      \./                  drizzle makes only the inner part
float splashAt(vec2 c, bool ground) {
    bool heavy = rain >= 0.45;
    for (int y = 0; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        int wide = x < 0 ? -x : x;
        // Only these places around a drop ever show anything
        if (y == 0 ? wide > 1 : y == 1 ? (wide == 0 || (!heavy && wide == 2)) : (wide != 2 || !heavy)) continue;
        vec2 at = c + vec2(float(x), float(y)); // where the drop hit
        vec3 d = dropAt(at);
        if (d.x > 13.0) continue;
        float mark = NONE;
        float side = x > 0 ? BACKSLASH : SLASH;
        if (y == 0 && d.x < 8.0) mark = wide == 1 ? side : heavy ? (d.x < 4.0 ? PLUS : DOT) : COLON;
        else if (y == 1 && wide == 2 && d.x >= 4.0 && d.x < 8.0) mark = side;
        else if (y == 1 && wide == 1 && !heavy && d.x >= 8.0) mark = DOT;
        else if (y == 2 && d.x >= 8.0) mark = DOT;
        if (mark == NONE) continue;
        if (ground) {
            if (landingRow(d.yz) != at.y) continue;
        } else if (blocks(at) > 0.5 || blocks(at + vec2(0.0, 1.0)) + blocks(at + vec2(0.0, 2.0)) < 1.5) continue;
        if (sheltered(at, slant)) continue;
        return mark;
    }
    return NONE;
}

void main() {
    // Screen position. In the water scenes the sky (g, cell, uv) and the tree (tg, tc)
    // are looked up at mirrored positions, each around its own waterline.
    vec2 screen = qt_TexCoord0 * grid;
    bool deep = scene > 2.5;
    // Every plane slides by its own amount as the viewpoint moves (cells at the edge of its travel)
    vec2 view = deep ? pan + vec2(0.30 * sin(fallTime * 0.09), 0.25 * sin(fallTime * 0.067 + 1.0)) : vec2(0.0);
    view *= vec2(1.0, 0.45);
    vec2 g0 = screen + view * 4.5;
    float lyric = -1.0; // character of a word in this cell
    float moonFace = 0.0;      // lit moon behind the words
    vec3 moonBack = vec3(0.0);
    vec2 cell0 = deep ? floor(g0) : min(floor(g0), grid - 1.0);
    vec2 local = g0 - cell0;
    float horizon = horizonRow();
    float shore = shoreRow();
    bool wet = scene > 0.5 && cell0.y >= horizon;
    bool mirrored = scene > 0.5 && cell0.y >= shore;
    vec2 g = g0;
    vec2 tg = g0;
    vec2 tc = cell0;
    if (scene < 0.5) {
        tg.x = treeX(g0);
        tc = vec2(floor(tg.x), cell0.y);
        local.x = tg.x - tc.x;
    }
    float depth0 = max(0.0, cell0.y + 0.5 - horizon);
    if (wet) {
        float ripple = (noise(vec2(cell0.y * 0.9 - fallTime * 0.55, floor(cell0.x / 6.0) * 0.35 + fallTime * 0.12)) - 0.5) * (1.0 + depth0 * 0.16);
        g.y = max(0.0, horizon - (g0.y - horizon) * horizon / (grid.y - horizon) * 0.92);
        g.x += ripple * 2.0;
        if (mirrored) {
            float stretch = scene < 1.5 ? 2.55 : scene < 2.5 ? 3.2 : 3.0;
            tg.y = shore - (g0.y - shore) * stretch;
            tg.x += ripple * 2.4;
            tc = vec2(floor(cell0.x + ripple * 2.4), floor(shore - 0.5 - (cell0.y - shore) * stretch));
        }
    }
    if (deep) g.x -= view.x * 3.7; // the sky hardly moves
    vec2 cell = deep ? vec2(floor(g.x), max(0.0, floor(g.y))) : clamp(floor(g), vec2(0.0), grid - 1.0);
    vec2 skyLocal = deep && !wet ? fract(g) : g0 - cell0;
    float size = 1.0; // of the characters: smaller far away, larger up close
    vec2 centre = cell + 0.5;
    vec2 uv = g / grid;
    // The arc of sun and moon ends at this scene's horizon
    float arc = (horizon / grid.y - 0.10) / 0.735;
    vec2 sunAtPos = scene < 0.5 ? sun : vec2(sun.x, horizon / grid.y - (0.865 - sun.y) * arc);
    vec2 moonAtPos = scene < 0.5 ? moon : vec2(moon.x, horizon / grid.y - (0.865 - moon.y) * arc);

    float day = smoothstep(-0.14, 0.22, sunAlt);   // twilight to full daylight
    float night = 1.0 - smoothstep(-0.2, 0.02, sunAlt);
    // The warm glow goes sooner below the horizon than it builds up above it
    float dusk = exp(-pow((sunAlt - 0.02) / (sunAlt < 0.02 ? 0.105 : 0.15), 2.0));
    // Blue hour: deepest about 25 minutes before sunrise and after sunset, gone when night is full
    float blueHour = exp(-pow((sunAlt + 0.095) / (sunAlt < -0.095 ? 0.065 : 0.060), 2.0));
    float overcast = smoothstep(0.4, 0.9, cloud);

    float idx = glyphAt(tc);
    float here = (idx > glyphs - 0.5 || idx == DOT || idx == STAR || idx == PLUS) ? 0.0 : 1.0; // solid(tc)
    vec2 sc = floor(toSource(tc + 0.5));
    vec3 tint = texture(colorSheet, sheetUv(sc, grid, frameOf(sc))).rgb;
    float land = landAt(tc);

    // Wet leaves are heavy and stick: the more it rains, the fewer fly. A falling leaf is a bright
    // one with nothing around it; it fades on its way instead of vanishing at once.
    float soaked = sqrt(min(1.0, rain * 2.2));
    if (soaked > 0.0 && here > 0.5 && idx > 11.5 && land == 0.0 && tc.y < horizon && max(tint.r, tint.g) > 0.5) {
        float stays = smoothstep(0.0, 0.12, noise(tc * vec2(0.045, 0.06) + 150.0) + 0.15 - 0.80 * soaked);
        if (stays < 1.0 && solidNearby(tc + vec2(1.0, 0.0)) + solidNearby(tc - vec2(1.0, 0.0))
                + solidNearby(tc + vec2(0.0, 1.0)) + solidNearby(tc - vec2(0.0, 1.0)) < 0.5) {
            tint *= stays;
            if (stays < 0.1) {
                idx = NONE;
                here = 0.0;
            }
        }
    }

    // Letters are leaves; strokes are bark, unless they are as yellow as a leaf
    float leaf = idx < glyphs - 0.5 ? max(step(12.5, idx), step(11.5, idx) * step(0.74 * tint.r, tint.g)) : 0.0;
    float onGround = scene < 0.5 ? step(grid.y * HORIZON, cell.y) : land > 0.0 ? 1.0 : 0.0;
    // Fallen leaves have the colour of the tree on top and turn to soil further down
    float below = cell.y - HORIZON * grid.y;
    float decayed = scene < 0.5 ? onGround * smoothstep(0.5, 8.5, below) : 0.45 * onGround;
    if (scene < 0.5 && onGround > 0.5) {
        if (idx > DOT && idx < V && tint.g > 0.845 * tint.r) leaf = 1.0; // grass
        tint = mix(tint, vec3(0.40, 0.27, 0.16) * max(tint.r, max(tint.g, tint.b)) * 1.25, 0.75 * decayed * leaf);
    }
    tint = recolor(tint, leafAmount * leaf * (1.0 - decayed));

    // --- Sky colour behind everything ---
    float h = clamp(g.y / horizon, 0.0, 1.0); // 0 zenith, 1 horizon
    vec3 blue = mix(vec3(0.030, 0.075, 0.145), vec3(0.120, 0.205, 0.285), h * h);
    blue = mix(blue, vec3(0.105, 0.115, 0.130) * (0.7 + 0.5 * h), overcast * 0.85);
    blue = mix(blue, vec3(0.300, 0.190, 0.085) * (0.45 + 0.75 * h), heat * 0.8 * (1.0 - overcast));
    vec3 sky = blue * day;
    vec3 twilight = mix(vec3(0.016, 0.046, 0.150), vec3(0.050, 0.120, 0.255), h * h);
    twilight = mix(twilight, vec3(0.040, 0.054, 0.086) * (0.7 + 0.5 * h), overcast * 0.9);
    sky += twilight * blueHour;
    float near = exp(-pow((uv.x - sun.x) * 1.7, 2.0));
    // A last thin line of warm light where the sun went down
    sky += vec3(0.34, 0.120, 0.015) * blueHour * pow(h, 13.0) * (0.25 + 0.75 * near) * (1.0 - 0.9 * overcast);
    sky += vec3(0.115, 0.125, 0.165) * flash;
    // Dawn and dusk: warm band on the horizon, strongest around the sun
    sky += vec3(0.42, 0.155, 0.045) * dusk * pow(h, 4.0 + 5.0 * blueHour) * (0.35 + 0.65 * near) * (1.0 - 0.6 * overcast);
    sky += vec3(0.090, 0.030, 0.070) * dusk * (1.0 - 0.7 * blueHour) * h * (1.0 - h) * 1.6 * (1.0 - 0.5 * overcast);

    vec2 toSun = (g - sunAtPos * grid) * vec2(ASPECT, 1.0);
    vec2 toMoon = (g - moonAtPos * grid) * vec2(ASPECT, 1.0);
    vec3 sunColor = mix(vec3(1.0, 0.46, 0.14), vec3(1.0, 0.86, 0.50), smoothstep(0.0, 0.45, sunAlt));
    float moonLit = 0.5 - 0.5 * cos(moonPhase * 6.28318);
    float sunUp = smoothstep(-0.12, 0.03, sunAlt);
    float moonUp = smoothstep(-0.08, 0.04, moonAlt);
    float sd = length(toSun);
    float md = length(toMoon);
    sky += sunColor * sunUp * (1.0 - 0.75 * overcast) * (0.36 * exp(-sd * sd / 60.0) + 0.13 * exp(-sd / 13.0));
    sky += vec3(0.60, 0.66, 0.78) * moonUp * moonLit * (1.0 - 0.75 * overcast) * mix(1.0, 0.25, day)
        * (0.20 * exp(-md * md / 55.0) + 0.055 * exp(-md / 13.0));

    // The great tree lights the air around it
    if (scene > 2.5) {
        vec2 aura = (g - vec2(118.0, 33.0)) / vec2(92.0, 42.0);
        vec3 warm = mix(vec3(0.075, 0.050, 0.022), leafColor.rgb * 0.065, leafAmount);
        sky += warm * exp(-dot(aura, aura) * 1.5) * (0.35 + 0.65 * night);
    }

    // Stars drown in haze near the horizon and in the light around the moon
    float starlight = night * (1.0 - 0.6 * overcast) * (1.0 - 0.85 * h * h * h) * (1.0 - 0.8 * moonUp * moonLit * exp(-md / 9.0));
    if (starlight > 0.01) {
        sky += vec3(0.017, 0.019, 0.026) * milkyWay(g) * starlight;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 c = floor(g) + vec2(float(x), float(y));
            if (hash(c + 101.0) <= 0.9978) continue; // bright ones only
            float mag = starAt(c);
            vec2 d = (g - c - 0.5 - starShift(c)) * vec2(ASPECT, 1.0);
            sky += starColor(c) * 0.17 * (mag - 0.6) * exp(-dot(d, d) * 7.0) * starlight; // a tight halo
        }
    }

    vec2 cloudSlide = vec2(scene < 0.5 ? 1.2 * lean : 0.0, 0.0);
    float cloudHere = cloudAt(centre + cloudSlide);
    vec3 cloudColor = mix(vec3(0.17, 0.18, 0.20), vec3(0.66, 0.69, 0.73), day);
    cloudColor *= 1.0 - 0.5 * overcast;
    cloudColor += vec3(0.28, 0.30, 0.38) * flash;
    cloudColor = mix(cloudColor, mix(vec3(0.30, 0.39, 0.60), vec3(0.27, 0.31, 0.40), overcast), blueHour * 0.75);
    cloudColor = mix(cloudColor, vec3(0.80, 0.42, 0.27), dusk * 0.6 * (1.0 - 0.6 * overcast));
    sky = mix(sky, cloudColor * 0.22, cloudAt(g + cloudSlide) * 0.7);
    // Far mountains, pale with distance
    vec3 far = vec3(0.012, 0.015, 0.024) + vec3(0.070, 0.105, 0.145) * day + vec3(0.10, 0.040, 0.050) * dusk + vec3(0.016, 0.040, 0.085) * blueHour + vec3(0.05, 0.055, 0.075) * flash
        + vec3(0.030, 0.034, 0.044) * moonUp * moonLit * night;
    far = mix(far, vec3(dot(far, vec3(0.3333))) * 0.75, overcast * 0.85);
    float crest = scene < 0.5 || horizon - g.y > 20.0 ? 1e4 : horizon - (deep ? farRidge(g.x) : ridge(g.x));
    float mountain = smoothstep(crest - 0.4, crest + 0.4, g.y);
    sky = mix(sky, mix(far, far * 1.7 + 0.004, smoothstep(crest, horizon, g.y)), mountain * (deep ? 0.72 : 1.0));
    // Nearer planes: wooded shore, then islets with trees of their own
    vec2 gp = g + vec2(view.x * 1.1, 0.0);
    vec2 gi = g + vec2(view.x * 2.0, 0.0);
    float pines = 0.0;
    vec2 islet = vec2(0.0);
    if (deep && horizon - g.y < 24.0) {
        float rise = horizon - gp.y > 15.0 ? 0.0 : pineRidge(gp.x);
        pines = smoothstep(horizon - rise - 0.25, horizon - rise + 0.25, gp.y);
        // Mist lies between the mountains and the woods
        sky += far * 1.1 * exp(-pow((g.y - horizon + 9.0) / 5.0, 2.0)) * (0.5 + noise(vec2(g.x * 0.04 - drift * 0.03, 87.0)));
        sky = mix(sky, mix(far * 0.42, far * 1.25, smoothstep(horizon - 7.0, horizon, g.y)), pines);
        // A low sun shines over the ridge and through the mist
        sky += sunColor * sunUp * dusk * (1.0 - 0.75 * overcast) * (0.42 * exp(-sd * sd / 90.0) + 0.24 * exp(-sd / 17.0)) * (1.0 - 0.6 * pines);
        if (horizon - gi.y < 13.0) islet = isletAt(vec2(gi.x, horizon - gi.y));
        if (islet.x > 0.5) sky *= 0.45;
    }

    // Rays over the meadow: the sun's by day, fainter ones from a bright moon
    vec2 lamp0 = (sunAlt > -0.12 ? sunAtPos : moonAtPos) * grid;
    vec3 rayLight = sunAlt > -0.12 ? sunColor * sunUp : vec3(0.55, 0.64, 0.82) * 0.65 * moonUp * moonLit * smoothstep(-0.12, -0.25, sunAlt);
    rayLight *= scene < 0.5 ? (1.0 - 0.95 * overcast) * (1.0 - 0.6 * cloudAt(lamp0)) : 0.0;
    bool rays = max(rayLight.r, rayLight.b) > 0.01;

    // --- Characters in the open sky ---
    bool open = idx > glyphs - 0.5;
    float hi = max(tint.r, max(tint.g, tint.b));
    bool star = !open && (idx == DOT || idx == STAR || idx == PLUS)
        && hi - min(tint.r, min(tint.g, tint.b)) < 0.2 * hi + 0.03;
    if (star) { // the clip's own stars are replaced by the sky's
        star = false;
        open = true;
        idx = NONE;
    }
    bool aboveGround = scene < 0.5 ? cell.y < grid.y * HORIZON : land == 0.0;
    float extra = 0.0; // roots and island block the sky like the tree does
    // Light falls on rock and roots from the side of the sun or moon
    float lightSide = (day > 0.3 ? sun.x : moon.x) < 0.5 ? -1.0 : 1.0;
    vec3 root = open || star ? rootAt(tc) : vec3(0.0);
    if (root.x > 0.0) {
        vec3 beside = rootAt(tc + vec2(lightSide, 0.0));
        float lit = clamp(0.45 + 0.55 * root.x + (root.x - beside.x) * 0.9, 0.12, 1.25);
        float grain = hash(vec2(tc.x - floor(root.y * tc.y), floor(tc.y / 3.0)));
        idx = root.x < 0.16 ? NONE : abs(root.y) > 3.6 ? (grain > 0.5 ? TILDE : DASH) : root.y < -0.45 ? SLASH : root.y > 0.45 ? BACKSLASH : PIPE;
        if (root.x > 0.5 && grain > 0.72) idx = grain > 0.86 ? X : 11.0;
        tint = mix(vec3(0.46, 0.31, 0.21), vec3(0.80, 0.56, 0.32), lit * 0.8) * lit * (1.0 - 0.42 * root.z);
        extra = 1.0;
        open = false;
        star = false;
        aboveGround = land == 0.0;
    } else if (scene > 0.5 && (open || star)) {
        float dx = tc.x - base().x;
        float down = (tc.y - base().y + 8.0 * zoom()) / (9.5 * zoom());
        float reach = zoom() * (6.5 + 17.0 * pow(clamp(down, 0.0, 1.2), 2.4));
        float grain = noise(vec2(dx * 0.45 / zoom() / (1.0 + max(down, 0.0)), 8.0));
        if (scene < 2.5 && down > 0.0 && down < 1.35 && abs(dx) < reach && (grain > 0.42 || abs(dx) < reach * 0.5)) {
            // Roots spreading from the trunk
            idx = abs(dx) < 3.0 * zoom() ? PIPE : dx < 0.0 ? SLASH : BACKSLASH;
            tint = vec3(0.50, 0.33, 0.20) * (0.45 + 0.75 * grain);
            extra = 1.0;
        } else if (land > 0.0) {
            float r = hash(tc + 5.0);
            float shade = noise(tc * vec2(0.16, 0.5));
            float water = fallAt(tc);
            if (water > 0.0) {
                float speed = 11.0 + 5.0 * hash(vec2(tc.x, 7.0));
                float run = mod(tc.y - fallTime * speed - hash(vec2(tc.x, 2.0)) * 20.0, 7.0);
                bool splash = mod(tc.y, 3.0) < 0.5 && hash(tc + floor(fallTime * 6.0)) < 0.45; // breaks on the ledges
                idx = splash ? (hash(tc) > 0.5 ? O : STAR) : run < 3.0 ? PIPE : run < 5.0 ? 9.0 : COLON;
                tint = mix(vec3(0.62, 0.70, 0.84), vec3(0.88, 0.96, 1.0), day) * (splash ? 1.15 : 0.55 + 0.6 * water) * (1.1 - run * 0.07);
            } else if (scene > 2.5) {
                float hx = rockHeight(tc + vec2(1.0, 0.0)) - rockHeight(tc - vec2(1.0, 0.0));
                float hy = rockHeight(tc + vec2(0.0, 1.0)) - rockHeight(tc - vec2(0.0, 1.0));
                float lit = clamp(0.34 + 2.4 * hy - 2.2 * hx * lightSide, 0.0, 1.0); // tops and the near side catch the light
                lit = max(lit, 0.75 * step(land, 1.9));
                float glowing = exp(-dx * dx / 2600.0) * exp(-(tc.y - 71.0) / 9.0); // light from the crown
                if (land < 1.9 || (lit > 0.72 && r < 0.45 && noise(tc * 0.13) > 0.42)) {
                    // Moss and fallen leaves on every ledge
                    idx = r < 0.22 ? TILDE : 14.0 + floor(hash(tc + 9.0) * 12.0);
                    tint = recolor(mix(vec3(0.60, 0.37, 0.14), vec3(1.0, 0.76, 0.30), hash(tc + 13.0)), leafAmount * 0.6) * (0.42 + 0.45 * lit + 0.3 * glowing);
                } else {
                    idx = lit < 0.10 ? NONE : lit < 0.20 ? DOT : lit < 0.30 ? COLON : lit < 0.46 ? (hx > 0.0 ? SLASH : BACKSLASH) : lit < 0.60 ? X : lit < 0.78 ? HASH : PERCENT;
                    tint = mix(vec3(0.36, 0.38, 0.44), vec3(0.52, 0.50, 0.48), day) * (0.22 + 1.0 * lit) + vec3(0.42, 0.27, 0.10) * glowing * (0.15 + lit);
                }
            } else if (land < 2.6) {
                // Fallen leaves on grass
                idx = r < 0.12 ? NONE : r < 0.3 ? TILDE : r < 0.42 ? DASH : 14.0 + floor(hash(tc + 9.0) * 12.0);
                tint = mix(vec3(0.62, 0.36, 0.13), vec3(0.95, 0.70, 0.26), hash(tc + 13.0)) * (0.45 + 0.6 * shade);
                tint = recolor(tint, leafAmount * 0.6);
            } else {
                // Rock
                float face = noise(vec2(tc.x * 0.34 + tc.y * 0.12, tc.y * 0.13 + 4.0)); // upright cracks and faces
                idx = face < 0.30 ? NONE : face < 0.40 ? PIPE : face > 0.72 ? (r < 0.5 ? HASH : X) : r < 0.30 ? SLASH : r < 0.55 ? BACKSLASH : r < 0.8 ? COLON : DOT;
                tint = vec3(0.40, 0.37, 0.36) * (0.15 + 1.1 * face * face + 0.25 * shade) * (1.15 - land * 0.03);
            }
            extra = 1.0;
        }
        if (extra > 0.0) {
            open = false;
            star = false;
            aboveGround = land == 0.0;
        }
    }

    // Volume of crown and trunk: a dome of hanging clumps, and a round trunk in the crown's shadow
    vec3 volume = vec3(1.0);
    if (deep && tg.y < 80.0 && abs(tg.x - 120.0) < 112.0) {
        vec2 q = toSource(tg);
        vec2 e = (q / grid - CROWN) / CROWN_R;
        vec2 lamp = day > 0.3 ? sunAtPos : moonAtPos;
        vec2 dir = normalize((lamp * grid - vec2(120.0, 36.0)) * vec2(ASPECT, 1.0) + vec2(0.01, -6.0));
        float c0 = noise(q * vec2(0.105, 0.075) + 31.0) * 0.7 + noise(q * vec2(0.24, 0.16) + 37.0) * 0.3;
        vec2 q1 = q + dir * vec2(3.2, 2.2);
        float c1 = noise(q1 * vec2(0.105, 0.075) + 31.0) * 0.7 + noise(q1 * vec2(0.24, 0.16) + 37.0) * 0.3;
        float form = 1.02 + 0.20 * dot(e, dir) + 1.25 * (c0 - c1) - 0.42 * smoothstep(0.46, 0.20, c0) - 0.16 * smoothstep(0.1, 0.9, e.y);
        float v = clamp(form, 0.40, 1.45);
        float dx = tg.x - base().x;
        float trunk = smoothstep(44.0, 50.0, tg.y) * step(tg.y, 78.0) * (1.0 - leaf) * step(abs(dx), 26.0);
        float round1 = dx / (13.0 + 0.5 * max(0.0, tg.y - 58.0));
        float bark = clamp(0.85 + 0.60 * round1 * lightSide + 0.35 * (1.0 - round1 * round1), 0.32, 1.6) * mix(0.75, 1.25, smoothstep(46.0, 66.0, tg.y));
        v = mix(v, bark, trunk);
        volume = mix(vec3(0.92, 0.90, 1.02), vec3(1.06, 1.0, 0.92), smoothstep(0.35, 0.9, v)) * v; // shadows lean blue
    }

    float streak = rain < 0.45 ? 1.0 : 3.0 + step(0.75, rain); // drizzle, rain, downpour
    vec3 dropTint = mix(vec3(0.54), vec3(0.85, 0.90, 0.95), day);
    vec3 starTint = vec3(-1.0);
    vec2 shift = vec2(0.0);
    if ((open || star) && aboveGround) {
        local = skyLocal;
        if (night > 0.0 && mountain < 0.5) {
            float mag = starAt(cell);
            if (mag > 0.0) {
                float pace = 0.6 + 1.8 * hash(cell + 103.0);
                float blink = 1.0 - (0.10 + 0.25 * mag) * (0.5 + 0.5 * sin(fallTime * pace + mag * 900.0));
                idx = mag > 0.93 ? STAR : mag > 0.79 ? PLUS : DOT;
                tint = starColor(cell) * (0.10 + 0.95 * mag) * blink * starlight;
                starTint = tint;
                shift = starShift(cell);
                star = true;
            }
        }
        // Daytime air: faint streaks that move with the wind
        if (wet) {
            if (open && !star) idx = NONE;
        } else if (open && day > 0.02 && night < 0.6) {
            float air = noise(vec2((cell.x - drift * 1.6) * 0.05, cell.y * 0.45));
            float r = hash(cell + 3.0);
            if (r < 0.22 + 0.5 * smoothstep(0.55, 0.8, air)) {
                idx = air > 0.66 ? (r < 0.3 ? TILDE : DASH) : DOT;
                tint = (blue * 1.5 + 0.03) * day + vec3(0.25, 0.10, 0.04) * dusk * h;
            } else if (!star || night < 0.02) {
                idx = NONE;
            }
        }

        // Moon: lit side follows the real phase
        vec2 m = (centre - moonAtPos * grid) * vec2(ASPECT, 1.0) / MOON_R;
        if (dot(m, m) < 1.0 && moonAlt > -0.1) {
            float w = sqrt(max(0.0, 1.0 - m.y * m.y));
            float c = cos(moonPhase * 6.28318);
            float lit = moonPhase < 0.5 ? smoothstep(-0.12, 0.12, m.x - c * w)
                                        : smoothstep(-0.12, 0.12, -c * w - m.x);
            float crater = noise(m * 2.6 + 9.0) * 0.7 + noise(m * 6.0 + 3.0) * 0.3;
            idx = lit < 0.35 ? DOT : crater > 0.62 ? O : crater > 0.45 ? ZERO : crater > 0.32 ? EIGHT : HASH;
            tint = mix(vec3(0.16, 0.17, 0.20), vec3(0.93, 0.94, 0.98) * (1.12 - 0.75 * crater), lit);
            tint = mix(tint, tint * 0.45 + blue, day * 0.8); // pale daytime moon
        }

        // Sun: dense core, softer rim, slowly turning rays
        vec2 s = (centre - sunAtPos * grid) * vec2(ASPECT, 1.0);
        float r = length(s);
        if (sunAlt > -0.12 && r < SUN_R + 4.5) {
            if (r < SUN_R) {
                float shimmer = hash(cell + floor(fallTime * 3.0));
                idx = r < SUN_R * 0.62 ? (shimmer > 0.5 ? HASH : PERCENT) : (shimmer > 0.5 ? EIGHT : ZERO);
                tint = mix(sunColor, vec3(1.0, 0.97, 0.86), (1.0 - r / SUN_R) * 0.8 * smoothstep(0.0, 0.4, sunAlt) + 0.05);
            } else if (r > SUN_R + 1.0) {
                float a = atan(s.y, s.x);
                float ray = cos(a * 8.0 + fallTime * 0.12);
                float reach = SUN_R + 3.6 + 0.8 * sin(fallTime * 0.8 + floor(a * 1.2732) * 2.1)
                    - 4.0 * (1.0 - smoothstep(-0.08, -0.03, sunAlt)); // drawn in once the sun is down
                if (ray > 0.2 && r < reach) {
                    float t = mod(a + 3.14159, 3.14159); // direction, 0..pi
                    idx = t < 0.39 || t > 2.75 ? DASH : t < 1.18 ? BACKSLASH : t < 1.96 ? PIPE : SLASH;
                    tint = sunColor * 0.8;
                }
            }
        }

        // Clouds pass in front of sun, moon and stars
        if (cloudHere > 0.04 && hash(cell + 21.0) < cloudHere * 2.2) {
            float covered = smoothstep(0.1, 0.5, cloudHere);
            vec3 back = idx < glyphs - 0.5 ? tint : vec3(0.0);
            idx = cloudGlyph(cloudHere * (1.0 - 0.35 * overcast));
            tint = mix(back, cloudColor * (0.45 + 0.6 * cloudHere), max(covered, 0.4));
        }

        // Mountain faces, and a flock of birds crossing by day
        if (mountain > 0.5) {
            float slope = ridge(centre.x + 1.0) - ridge(centre.x - 1.0);
            float r = hash(cell + 33.0);
            idx = centre.y - crest < 1.1 ? (slope > 0.25 ? SLASH : slope < -0.25 ? BACKSLASH : DASH) : r < 0.16 ? (slope > 0.0 ? SLASH : BACKSLASH) : r < 0.3 ? DOT : NONE;
            tint = far * (centre.y - crest < 1.1 ? 2.6 : 1.9) + 0.012;
            if (deep) {
                // Finer characters: ridges and gullies, lit from one side
                vec2 fine = g * 1.7;
                vec2 fc = floor(fine);
                vec2 fp = (fc + 0.5) / 1.7;
                float top = horizon - farRidge(fp.x);
                float below = fp.y - top;
                float gully = noise(vec2(fp.x * 0.30 + below * 0.22, below * 0.10 + 90.0)) - noise(vec2((fp.x + 1.2 * lightSide) * 0.30 + below * 0.22, below * 0.10 + 90.0));
                float lit = clamp(0.40 + 2.2 * gully, 0.0, 1.0) * exp(-max(below, 0.0) * 0.075);
                float peak = smoothstep(10.0, 15.0, horizon - fp.y); // snow caps
                idx = below < 0.0 ? NONE : below < 0.7 ? (hash(fc) > 0.5 ? DASH : TILDE) : lit > 0.42 ? SLASH : lit > 0.32 ? BACKSLASH : lit > 0.20 ? COLON : lit > 0.10 ? DOT : NONE;
                tint = far * (1.2 + 2.2 * lit) + (vec3(0.05, 0.055, 0.065) + vec3(0.20, 0.22, 0.24) * day) * peak * lit * 1.6 + 0.008;
                if (!wet) {
                    local = fract(fine);
                    size = 1.7;
                }
            }
        } else if (scene > 0.5 && !wet && day > 0.3 && rain + snow + hail < 0.1) {
            for (int i = 0; i < 7; i++) {
                float n = float(i);
                vec2 bird = vec2(mod(fallTime * 1.6 + 30.0 - abs(n - 3.0) * 2.6, grid.x + 40.0) - 20.0, horizon * 0.52 + (n - 3.0) * 1.1 + sin(fallTime * 0.3 + n) * 0.7);
                if (floor(bird) == cell) {
                    idx = sin(fallTime * 5.0 + n * 1.3) > -0.2 ? V : DASH;
                    tint = vec3(0.60, 0.64, 0.68) * day;
                }
            }
        }

        if (deep && (pines > 0.5 || islet.x > 0.5)) {
            bool tiny = islet.x > 0.5;
            vec2 fine = (tiny ? gi : gp) * (tiny ? 1.9 : 1.45);
            vec2 fc = floor(fine);
            float r2 = hash(fc + 35.0);
            if (tiny) {
                vec3 leafy = recolor(mix(vec3(0.62, 0.40, 0.15), vec3(1.0, 0.82, 0.42), islet.y), leafAmount);
                idx = islet.x < 1.5 ? (r2 < 0.12 ? NONE : 15.0 + floor(r2 * 12.0)) : islet.x < 2.5 ? PIPE : r2 < 0.4 ? HASH : COLON;
                tint = islet.x < 1.5 ? leafy * (0.34 + 0.50 * islet.y) : vec3(0.26, 0.20, 0.17);
                tint = mix(tint, far * 1.8, 0.30) * (0.85 + 0.35 * day);
            } else {
                idx = r2 < 0.30 ? SLASH : r2 < 0.55 ? BACKSLASH : r2 < 0.75 ? PIPE : NONE;
                tint = far * (0.75 + 0.75 * hash(vec2(floor(gp.x / 3.2), 65.0))) + 0.004;
            }
            if (!wet) {
                local = fract(fine);
                size = tiny ? 1.9 : 1.45;
            }
        }

        // Lightning, in front of the clouds and behind the tree
        if (flash > 0.02 && cell.y > 6.0) {
            float bx = boltX(cell.y);
            float next = boltX(cell.y + 1.0);
            if (centre.x > min(bx, next) - 0.6 && centre.x < max(bx, next) + 0.6) {
                idx = abs(next - bx) < 0.5 ? PIPE : next < bx ? SLASH : BACKSLASH;
                tint = mix(tint, vec3(0.93, 0.95, 1.0), min(1.0, flash * 1.6));
            }
        }

        // Rain, hail and snow
        cell = cell0; // falls through the air, so never mirrored
        float before = idx;
        vec3 tintBefore = tint;
        if (rain > 0.01) {
            vec3 d = dropAt(cell);
            if (d.x < streak && !sheltered(cell, slant)) {
                idx = rain < 0.45 ? COLON : slant > 0.25 ? SLASH : PIPE;
                tint = dropTint * (rain < 0.45 ? 0.85 : (streak + 1.0 - d.x) / (streak + 1.0));
            } else if (!wet) {
                float burst = splashAt(cell, false);
                if (burst < NONE) {
                    idx = burst;
                    tint = dropTint * 0.9;
                }
            }
        }
        float stone = hash(vec2(cell.x, 31.0));
        float travel = floor(cell.y - fallTime * (38.0 + 14.0 * stone) - stone * 200.0);
        if (hail > 0.01 && mod(travel, 20.0) < 0.5 && hash(vec2(cell.x, floor(travel / 20.0))) < hail * 0.5 && !sheltered(cell, 0.0)) {
            idx = stone > 0.5 ? O : ZERO;
            tint = vec3(0.92, 0.95, 1.0);
        }
        float sway = floor(1.5 * sin(fallTime * 0.7 + cell.y * 0.15));
        float col = floor(cell.x + cell.y * slant * 0.6 + sway);
        float k = hash(vec2(col, 11.0));
        travel = floor(cell.y - fallTime * (3.0 + 3.0 * k) - k * 200.0);
        if (snow > 0.01 && mod(travel, 12.0) < 0.5 && hash(vec2(col, floor(travel / 12.0) + 0.5)) < snow * 0.6) {
            idx = k > 0.5 ? STAR : DOT;
            tint = vec3(0.6 + 0.4 * k);
        }
        // Leaves torn off by strong wind stream away to the left, mostly from the crown on
        if (scene < 0.5 && push > 0.02 && cell.y > 14.0) {
            float path = cell.y + 0.10 * cell.x + 2.2 * sin(cell.x * 0.055 + fallTime * 0.35) + 1.1 * sin(cell.x * 0.13 - fallTime * 0.6);
            float lane = floor(path); // they sink a little on the way
            float speed = 24.0 + 22.0 * hash(vec2(lane, 121.0));
            travel = floor(cell.x + fallTime * speed + hash(vec2(lane, 123.0)) * 300.0);
            vec2 one = vec2(lane, floor(travel / 23.0));
            float many = push * 0.55 * (1.0 - 0.7 * soaked) * mix(0.12, 1.0, smoothstep(205.0, 110.0, cell.x)) * smoothstep(14.0, 34.0, cell.y);
            float odds = many - hash(one + 125.0);
            if (mod(travel, 23.0) < 0.5 && odds > 0.0) {
                idx = 15.0 + floor(hash(one + floor(fallTime * 4.0)) * 11.9); // tumbling
                tint = recolor(mix(vec3(0.72, 0.45, 0.17), vec3(1.0, 0.80, 0.36), hash(one + 127.0)), leafAmount)
                    * (0.62 + 0.40 * day) * smoothstep(0.0, 0.05, odds);
            }
        }
        if (deep && (idx != before || tint != tintBefore)) {
            local = g0 - cell0;
            size = 1.0;
        }

        // Birds that come with music: flying notes, a melody of seven and some on their own, behind the tree
        if (birds > 0.0 && !wet && g.y < 46.0) for (int i = 0; i < 12; i++) {
            float n = float(i);
            bool melody = i < 7;
            float own = hash(vec2(n, 131.0));
            float trip = melody ? 30.0 : 24.0 + 14.0 * own; // seconds from edge to edge
            float t = birds - flee - (melody ? 1.0 + n * 1.05 : 4.0 + (n - 7.0) * 4.1);
            float lap = floor(t / trip);
            if (lap < 0.0) continue; // not here yet
            float way = t / trip - lap;
            bool left = !melody && own > 0.45;
            // The seven sit on the lines of a stave, a new tune on every trip
            float height = melody ? 15.0 + 1.7 * floor(6.0 * hash(vec2(n, lap + 133.0))) : 12.0 + 26.0 * hash(vec2(n, lap + 135.0));
            // Up on the beat, then folding; without a beat to follow each keeps its own slow time
            float since = beat - 0.07 * own;
            if (beat > 2.0) since = fract(birds * (0.8 + 0.25 * own) + own) / 0.9;
            if (flee > 0.0) since = fract(birds * 3.2 + own) * 0.5; // startled, they flap fast
            float up = since < 0.0 ? 0.0 : exp(-since * 5.0);
            vec2 at = vec2((left ? 1.0 - way : way) * (grid.x + 16.0) - 8.0,
                height + 1.2 * sin(birds * 0.5 + n * 1.7) - 4.0 * sin(way * 3.14159) - 0.8 * up);
            if (flee > 0.0) {
                // Off to the nearest side, climbing, faster and faster; one starts a little after the other
                float rush = max(0.0, flee - 0.4 * own);
                float glide = (left ? -1.0 : 1.0) * (grid.x + 16.0) / trip * (1.0 - exp(-2.0 * flee)) / 2.0;
                at.x += glide + (at.x < grid.x * 0.5 ? -1.0 : 1.0) * 21.0 * rush * rush;
                at.y -= (1.5 + 2.0 * hash(vec2(n, 137.0))) * rush * rush;
            }
            bool pair = i == 2 || i == 5 || i == 9;
            vec2 d = g - at + vec2(pair ? 3.0 : 1.5, 2.5);
            if (d.x < 0.0 || d.x >= (pair ? 6.0 : 3.0) || d.y < 0.0 || d.y >= 3.0) continue;
            vec2 part = floor(d); // column, row
            float wing = up > 0.45 ? 2.0 : up > 0.16 ? 1.0 : 0.0;
            float mark = NONE;
            if (pair) {
                //  |~~|        two heads under one beam, which
                //  |  |   |--|     beats like a pair of wings
                // 0| 0|  0| 0|
                bool stem = part.x == 1.0 || part.x == 4.0;
                float beam = wing > 1.5 ? 0.0 : 1.0;
                if (part.y == 2.0 && (part.x == 0.0 || part.x == 3.0)) mark = ZERO;
                else if (stem && part.y >= beam) mark = PIPE;
                else if (part.y == beam && part.x > 1.0 && part.x < 4.0) mark = wing == 1.0 ? TILDE : DASH;
            } else {
                //  |\              a head with a stem, whose flag
                //  |    |~    |/    beats like a wing
                // 0|   0|   0|
                if (part.y == 2.0 && part.x == 0.0) mark = ZERO;
                else if (part.x == 1.0) mark = PIPE;
                else if (part.x == 2.0 && part.y == (wing > 1.5 ? 0.0 : 1.0)) mark = wing > 1.5 ? BACKSLASH : wing > 0.5 ? TILDE : SLASH;
            }
            if (mark == NONE) continue;
            idx = mark;
            tint = mix(vec3(0.70, 0.73, 0.80), vec3(0.94, 0.96, 0.98), day) * (melody ? 0.85 : 0.62 + 0.23 * own) * (1.0 + 0.25 * up);
            local = d - part;
            size = 1.0;
        }

        // Words of the song: big letters made of small ones, in the sky behind the tree. They build up in
        // reading order; when their time is over they come loose and blow away with the wind.
        if (!wet && cell0.y < WORD_ROWS + 8.0 && max(wordNow, wordOld) > -0.5) {
            vec4 word = wordAt(cell0, wordNow);
            float mark = floor(word.r * 255.0 + 0.5);
            float since = wordAge - 0.65 * word.g; // since the writing came past here
            float space = word.b * smoothstep(-0.10, 0.20, since); // kept free around the letters
            float own = since - 0.12 * hash(cell0 + 171.0);
            if (own < 0.0) mark = 255.0;
            else if (own < 0.13 && mark < 254.5) mark = LETTERS - 1.0 - floor(hash(cell0 + floor(wordAge * 24.0)) * 38.0); // not sure yet which letter
            float light = 1.0;
            if (wordOld > -0.5 && space < 0.9) { // the new words push the old ones out
                space = max(space, wordAt(cell0, wordOld).b * (1.0 - smoothstep(0.0, 0.9, wordGone)));
                // Four groups that let go one after the other
                for (int i = 0; i < 4; i++) {
                    if (mark < 254.5) break;
                    float t = max(0.0, wordGone - 0.13 * float(i));
                    vec2 from = cell0 + floor(t * t * vec2(24.0 + 46.0 * noise(vec2(cell0.y * 0.31, 173.0 + float(i))),
                        2.5 - 9.0 * noise(vec2(cell0.x * 0.035, 175.0 + float(i)))) + 0.5);
                    if (floor(hash(from + 177.0) * 4.0) != float(i)) continue;
                    if (hash(from + 179.0) < smoothstep(0.25, 1.25, t)) continue; // fewer on the way
                    mark = floor(wordAt(from, wordOld).r * 255.0 + 0.5);
                    if (mark < 254.5) light = 1.0 - 0.75 * smoothstep(0.1, 1.2, t);
                }
            }
            // See-through: sun and moon go on between the letters and shine through them
            float sunDisc = sunAlt > -0.12 ? 1.0 - smoothstep(SUN_R - 0.4, SUN_R + 0.2, length((cell0 + 0.5 - sunAtPos * grid) * vec2(ASPECT, 1.0))) : 0.0;
            float moonDisc = moonUp * (1.0 - smoothstep(MOON_R - 0.4, MOON_R + 0.2, length((cell0 + 0.5 - moonAtPos * grid) * vec2(ASPECT, 1.0))));
            float disc = max(sunDisc, moonDisc);
            // The moon stays whole behind the words: a soft round disc in its real phase, only while they touch it
            vec2 m = (g0 - moonAtPos * grid) * vec2(ASPECT, 1.0) / MOON_R;
            if (dot(m, m) < 1.1 && moonAlt > -0.1) {
                float touch = 0.0;
                for (int i = 0; i < 9; i++) {
                    vec2 at = floor(moonAtPos * grid + MOON_R * 0.7 * vec2((mod(float(i), 3.0) - 1.0) / ASPECT, floor(float(i) / 3.0 + 0.01) - 1.0));
                    if (at.y < 0.0 || at.y >= WORD_ROWS) continue;
                    vec4 near = wordAt(at, wordNow);
                    touch = max(touch, near.b * smoothstep(-0.1, 0.5, wordAge - 0.65 * near.g));
                    if (wordOld > -0.5) touch = max(touch, wordAt(at, wordOld).b * (1.0 - smoothstep(0.1, 0.9, wordGone)));
                }
                float w = sqrt(max(0.0, 1.0 - m.y * m.y));
                float c = cos(moonPhase * 6.28318);
                float lit = moonPhase < 0.5 ? smoothstep(-0.12, 0.12, m.x - c * w) : smoothstep(-0.12, 0.12, -c * w - m.x);
                float round = 1.0 - smoothstep(0.93, 1.0, length(m));
                moonFace = round * lit * moonUp * touch * (1.0 - 0.6 * day) * (1.0 - 0.75 * overcast);
                moonBack = (vec3(0.245, 0.25, 0.265) - 0.12 * noise(m * 2.6 + 9.0)) * (moonFace + 0.12 * round * moonUp * touch * night * (1.0 - overcast)) * 1.0;
            }
            tint *= 1.0 - mix(mix(0.75, 0.66, disc), 0.58, moonFace) * space; // sky and clouds step back
            if (mark < 254.5 || (space > 0.95 && disc < 0.5)) {
                idx = NONE;
                if (mark < 254.5) {
                    idx = DOT;
                    lyric = mark;
                    // Between beats the letters rest a little darker, so a beat has room to rise
                    float pulse = beat < 2.0 ? beatPower * exp(-beat * 4.5) : 0.0;
                    float rest = beat < 2.0 ? 0.80 : 1.0;
                    tint = mix(vec3(0.70, 0.73, 0.80), vec3(0.90, 0.92, 0.94), day);
                    tint = mix(mix(tint, vec3(1.0, 0.98, 0.90), sunDisc), vec3(0.97), 0.8 * moonDisc * (1.0 - sunDisc));
                    // The word that is sung now has the colour of the theme, the others a hint of it
                    float own = 0.0;
                    if (mark == floor(word.r * 255.0 + 0.5) && wordNow > -0.5) {
                        own = step(sung.x, word.g) * step(word.g, sung.y) * smoothstep(-0.02, 0.10, sungAge);
                        own = max(own, step(sung.z, word.g) * step(word.g, sung.w) * (1.0 - smoothstep(0.05, 0.45, sungAge)));
                    }
                    float grey = dot(wordTint.rgb, vec3(0.299, 0.587, 0.114));
                    vec3 paint = max(vec3(0.0), mix(vec3(grey), wordTint.rgb, 1.7));
                    paint /= max(0.001, max(paint.r, max(paint.g, paint.b)));
                    tint *= mix(vec3(1.0), paint, 0.10 + 0.22 * pulse); // a hint, more on the beat
                    tint = mix(tint * (rest + 0.42 * pulse), paint * (0.92 + 0.45 * pulse), own);
                    tint *= light;
                }
                local = g0 - cell0;
                size = 1.0;
            }
        }
    } else if (open && !aboveGround) {
        // Bouncing hail and settled snow on the ground
        float tick = floor(fallTime * 9.0);
        if (scene < 0.5) cell = tc;
        if (cell.y < grid.y * 0.93) {
            if (hash(cell + tick) < hail * 0.08) {
                idx = hail > 0.3 && hash(cell + tick + 9.0) > 0.5 ? O : hash(cell - tick) > 0.6 ? PLUS : DOT;
                tint = mix(vec3(0.42), vec3(0.62, 0.66, 0.70), day);
            } else if (hash(cell + 61.0) < snowCover * 0.75) {
                idx = hash(cell + 67.0) > 0.6 ? STAR : hash(cell + 71.0) > 0.5 ? DASH : DOT;
                tint = mix(vec3(0.42, 0.44, 0.50), vec3(0.82, 0.86, 0.92), day);
            }
        }
    } else if (!star) {
        // Tree and ground take the light of the hour
        tint *= mix(vec3(1.0), vec3(1.22, 1.16, 1.05) * (1.0 - 0.2 * overcast), day);
        tint *= mix(vec3(1.0), vec3(1.12, 0.92, 0.78), dusk * 0.7);
        tint *= mix(vec3(1.0), vec3(0.84, 0.84, 1.16), blueHour * 0.7);
        tint += vec3(0.16, 0.17, 0.22) * flash;
        if (deep && extra < 0.5) tint *= volume;
        // Snow settles on whatever is open to the sky: branch tips first, then further in
        float depth = 0.0;
        if (snowCover > 0.01) for (int i = 1; i <= 4; i++) depth += solidNearby(tc - vec2(0.0, float(i)));
        float lying = snowCover * (aboveGround ? 1.0 - depth / 4.0 * (1.15 - 0.5 * snowCover) : 0.85);
        if (fallAt(tc) > 0.0 && land > 0.0) lying = 0.0;
        if (land > 2.6) lying *= 0.35;
        if (snowCover > 0.01 && (!aboveGround || solidNearby(tc + vec2(1.0, 0.0)) + solidNearby(tc - vec2(1.0, 0.0)) > 0.5))
            tint = mix(tint, mix(vec3(0.60, 0.63, 0.70), vec3(0.95, 0.97, 1.0), day), clamp(lying * 1.3, 0.0, 0.95));
    }

    // Rain on the meadow: each drop falls on to its own spot on the ground and bursts there
    if (scene < 0.5 && !aboveGround && rain > 0.01) {
        vec3 d = dropAt(cell0);
        float burst = NONE;
        if (d.x < streak && cell0.y < landingRow(d.yz) && !sheltered(cell0, slant)) burst = rain < 0.45 ? COLON : slant > 0.25 ? SLASH : PIPE;
        else burst = splashAt(cell0, true);
        if (burst < NONE) {
            idx = burst;
            tint = dropTint * 0.85;
            local = g0 - cell0;
        }
    }

    // --- Water surface ---
    bool surface = wet && (mirrored || open || star || (extra == 0.0 && here < 0.5));
    float sparkle = 0.0;
    if (surface) {
        float seen = idx < glyphs - 0.5 ? 1.0 : 0.0;
        tint *= mix(0.78, 0.50, depth0 / (grid.y - horizon)) * (here < 0.5 ? 1.0 - 0.45 * overcast : 1.0);
        float far1 = 1.0 + depth0 * 0.10; // waves grow towards the viewer
        float wave = noise(vec2((cell0.x + fallTime * (0.5 + 0.06 * windOf())) * 0.16 / far1, cell0.y * 1.7 - fallTime * 0.35));
        vec3 sheen = sky * 1.5 + vec3(0.020, 0.028, 0.040) + vec3(0.03, 0.05, 0.06) * day;
        if (wave > 0.66 || (seen < 0.5 && wave > 0.54)) {
            idx = wave > 0.76 ? TILDE : DASH;
            tint = mix(sheen, max(sheen, tint), 0.6 * seen);
        }
        // Path of light under sun and moon
        float wide = 2.6 + depth0 * 0.42;
        float sunPath = exp(-pow((g0.x - sun.x * grid.x) / wide, 2.0)) * sunUp * step(0.0, sunAlt + 0.05) * (1.0 - 0.8 * overcast);
        float moonPath = exp(-pow((g0.x - moon.x * grid.x) / wide, 2.0)) * moonUp * moonLit * night * (1.0 - 0.8 * overcast);
        float twinkle = hash(cell0 + floor(fallTime * 1.6 + hash(cell0) * 4.0) * 1.7);
        bool shaded = mirrored && seen > 0.5 && here + extra > 0.5;
        if (!shaded && twinkle < 0.62 * max(sunPath, moonPath)) {
            idx = twinkle < 0.2 ? TILDE : DASH;
            tint = sunPath > moonPath ? sunColor : vec3(0.80, 0.85, 0.95);
            sparkle = 0.05;
        }
        // Rain rings, and foam where falls and shore meet the water
        float beat = floor(fallTime * 7.0);
        if (hash(cell0 + beat) < max(rain, hail) * 0.06) {
            idx = hash(cell0 - beat) > 0.5 ? O : DOT;
            tint = mix(vec3(0.42), vec3(0.62, 0.66, 0.70), day);
        }
        float foam = step(0.01, fallAt(vec2(cell0.x + floor(hash(cell0 + beat) * 5.0) - 2.0, shore - 1.0))) * step(shore - 0.5, cell0.y) * step(cell0.y, shore + 1.5);
        bool edge = cell0.y == shore && landAt(vec2(cell0.x, shore - 1.0)) > 0.0;
        if (foam > 0.5 || (edge && hash(cell0 + floor(fallTime * 0.8)) < 0.55)) {
            idx = foam > 0.5 && hash(cell0 + beat) > 0.4 ? O : TILDE;
            tint = mix(vec3(0.34, 0.38, 0.46), vec3(0.72, 0.80, 0.86), day) * (foam > 0.5 ? 1.2 : 0.8);
        }
    }

    // --- Glyph ---
    if (tint == starTint) local = clamp(local - shift, 0.0, 1.0); // still a star: nothing passed in front
    // Gradients from the continuous coordinate: the atlas UV jumps at cell edges.
    // 0.7 biases towards the sharper mip.
    if (surface) {
        local = g0 - cell0;
        size = 1.0;
    }
    vec2 gx = dFdx(screen) / vec2(glyphs, 1.0) * 0.7 * size;
    vec2 gy = dFdy(screen) / vec2(glyphs, 1.0) * 0.7 * size;
    float lx = clamp(local.x, 0.04, 0.96); // keep neighbouring glyphs out
    float ink = textureGrad(atlas, vec2((min(idx, glyphs - 1.0) + lx) / glyphs, local.y), gx, gy).r;
    ink *= step(idx, glyphs - 0.5);
    if (lyric > -0.5 && idx == DOT) {
        vec2 fit = vec2(glyphs / LETTERS, 1.0);
        ink = textureGrad(letters, vec2((lyric + lx) / LETTERS, local.y), gx * fit, gy * fit).r;
    }

    // --- Glow baked with the animation ---
    vec2 src = toSource(tg);
    vec2 p = src * 0.5 - 0.5;
    vec2 b = floor(p);
    vec2 f = p - b;
    f = f * f * (3.0 - 2.0 * f);
    vec3 glow = vec3(0.0);
    float canopy = 1.0 - smoothstep(0.78, 1.03, length((src / grid - CROWN) / CROWN_R));
    if (canopy > 0.0 || (!deep && src.y > grid.y * 0.84)) glow = mix(mix(glowAt(b), glowAt(b + vec2(1.0, 0.0)), f.x),
                    mix(glowAt(b + vec2(0.0, 1.0)), glowAt(b + vec2(1.0, 1.0)), f.x), f.y);
    // Outside the canopy it belongs to the stars
    glow = recolor(glow, leafAmount * (1.0 - decayed)); // star glow is grey, so it stays as it is
    float isSky = (1.0 - canopy) * step(src.y, grid.y * (deep ? 0.84 : 0.875));
    if (scene > 0.5) glow *= (1.0 - smoothstep(79.0, 84.0, src.y)) * (mirrored ? 0.55 : wet ? mix(0.3, 1.0, canopy) : 1.0);
    // Grey glow near the crown's rim comes from the clip's old stars, gold from leaves
    float gold = (glow.r - glow.b) / max(glow.r, 0.001);
    glow *= volume * (1.0 - isSky) * mix(smoothstep(0.10, 0.45, gold), 1.0, max(smoothstep(0.25, 0.75, canopy), step(grid.y * 0.875, src.y)));

    // Foliage and bark block the sky; single falling leaves do not
    float body;
    if (mirrored) {
        body = smoothstep(0.35, 0.9, (here * 2.0 + solidNearby(tc + vec2(1.0, 0.0)) + solidNearby(tc - vec2(1.0, 0.0))
            + solidNearby(tc + vec2(0.0, 1.0)) + solidNearby(tc - vec2(0.0, 1.0))) / 6.0);
        body = max(body, smoothstep(0.02, 0.10, max(glow.r, glow.b)) * canopy);
    } else {
        body = scene < 0.5 ? texture(soft, qt_TexCoord0).g : insideTree(tg);
    }
    vec3 earth = vec3(0.050, 0.034, 0.020) * day + vec3(0.05, 0.018, 0.008) * dusk + vec3(0.006, 0.012, 0.026) * blueHour;
    if (wet) sky = sky * 0.72 + vec3(0.004, 0.008, 0.013) + vec3(0.004, 0.016, 0.022) * day;
    vec3 back = sky * (1.0 - 0.8 * max(body, extra * 0.6));
    back += sparkle * tint;

    earth = mix(earth, vec3(0.13, 0.14, 0.16) * (0.35 + 0.65 * day), snowCover * 0.8);
    if (scene < 0.5) {
        // The topmost earth shows a little of the leaves on it, most under the tree
        float litter = exp(-0.5 * pow((tg.x - 129.0) / 40.0, 2.0)) * exp(-max(0.0, below) / 2.2);
        earth += mix(vec3(0.60, 0.42, 0.14), leafColor.rgb, leafAmount) * 0.10 * litter * (0.45 + 0.55 * day);
        back = mix(back, earth, smoothstep(HORIZON - 0.012, HORIZON + 0.008, qt_TexCoord0.y));
    } else {
        if (land > 0.0) back = mix(back, earth * (land > 2.6 ? 0.6 : 1.0), mirrored ? 0.5 : 0.9);
        // Haze over the far shore, spray below the falls
        vec3 haze = vec3(0.020, 0.023, 0.030) + vec3(0.085, 0.105, 0.120) * day + vec3(0.09, 0.035, 0.012) * dusk + vec3(0.012, 0.030, 0.062) * blueHour;
        haze = mix(haze, vec3(dot(haze, vec3(0.3333))) * 0.5, overcast * 0.9);
        float bank = 0.6 + 0.8 * noise(vec2(g0.x * 0.03 - drift * 0.05, 2.0));
        back += haze * exp(-pow((g0.y - horizon) / 2.6, 2.0)) * bank * (1.0 - max(body, extra)) * (mirrored ? 0.5 : 1.0);
        if (scene > 2.5) {
            float dx = g0.x - base().x;
            float spray = 1.2 * exp(-pow((dx + 47.0) / 9.0, 2.0)) + exp(-pow((dx - 38.0) / 7.0, 2.0)) + 0.5 * exp(-pow((dx + 27.0) / 4.0, 2.0)) + 0.5 * exp(-pow((dx - 58.0) / 5.0, 2.0));
            back += (haze * 1.6 + 0.02) * spray * exp(-pow((g0.y - shore) / 3.2, 2.0));
        }
    }

    // Fog: slow banks, thickest near the ground, in front of everything
    if (fog > 0.0) {
        vec2 q = vec2(g0.x - drift * 0.6, g0.y * 2.4);
        float bank = noise(q * 0.022 + 5.0) * 0.6 + noise(q * 0.06 + 23.0) * 0.4;
        float thick = clamp(fog * (0.50 + 0.60 * bank) * mix(0.70, 1.15, smoothstep(0.1, 0.85, qt_TexCoord0.y)), 0.0, 0.92);
        vec3 fogColor = mix(vec3(0.075, 0.080, 0.090), vec3(0.265, 0.280, 0.300), day) + vec3(0.10, 0.045, 0.02) * dusk + vec3(0.010, 0.035, 0.085) * blueHour;
        back = mix(back, fogColor, thick);
        glow *= 1.0 - 0.8 * thick;
        tint = mix(tint, fogColor * 1.45, thick * 0.85);
    }

    back += moonBack;
    float lum = dot(back, vec3(0.3333));
    vec3 color = mix(back + glow * (1.0 - 0.35 * day), tint + back * 0.4, ink) + glow * ink * 0.5;
    if (rays) {
        float shaft = texture(soft, qt_TexCoord0).r;
        shaft /= 1.0 + 0.35 * shaft; // keep colour in the brightest leaves
        float ground = smoothstep(HORIZON + 0.07, HORIZON - 0.01, qt_TexCoord0.y);
        float power = max(rayLight.r, rayLight.b);
        float tree = max(here * ink, body) * ground;
        // Leaves out of the light fall into shade; those in it glow
        color *= mix(1.0, 0.88 + 0.50 * shaft, tree * power);
        color += rayLight * shaft * mix(0.21 + 0.12 * ink * (1.0 - here), 0.10, tree) * mix(0.35, 1.0, ground);
    }
    if (deep) {
        // Beams from the sun or moon, broken up by the crown, falling in front of the scene
        bool byDay = sunUp > 0.4;
        vec2 lamp = (byDay ? sunAtPos : moonAtPos) * grid + vec2(view.x * 3.7, 0.0);
        vec2 ray = (g0 - lamp) * vec2(ASPECT, 1.0);
        float a = atan(ray.x, ray.y + 0.001);
        float beam = noise(vec2(a * 7.0 + fallTime * 0.020, 95.0)) * (0.55 + 0.45 * noise(vec2(a * 19.0 - fallTime * 0.031, 97.0)));
        beam = smoothstep(0.20, 0.85, beam) * exp(-length(ray) / 48.0) * smoothstep(5.0, 26.0, length(ray));
        beam *= smoothstep(1.75, 0.9, abs(a)) * (1.0 - 0.9 * overcast) * (wet ? exp(-depth0 / 7.0) : 1.0);
        color += beam * (byDay ? sunColor * 0.34 * sunUp : vec3(0.42, 0.50, 0.66) * 0.20 * moonUp * moonLit);

        // Mist on the water in front of the island
        float veil = noise(vec2(g0.x * 0.022 - drift * 0.05 + fallTime * 0.012, 99.0)) * noise(vec2(g0.x * 0.06 + fallTime * 0.02, g0.y * 0.25));
        color += (far * 1.1 + 0.008) * veil * exp(-pow((g0.y - shore - 0.5) / 2.6, 2.0));

        // Darker towards the frame, so the eye goes to the tree
        vec2 off = (qt_TexCoord0 - vec2(0.5, 0.48)) * vec2(1.25, 1.15);
        color *= 1.0 - 0.75 * smoothstep(0.30, 0.85, length(off));

        // Closest plane: large characters, slightly out of focus, mostly silhouette
        vec2 nearSize = grid / 1.55;
        vec2 ng = (screen + view * vec2(13.0, 9.0)) / 1.55;
        vec2 nc = floor(ng);
        vec3 close = nearAt(nc + 0.5, nearSize);
        float up = nearSize.y - nc.y - 0.5;
        bool ground = up < 11.0 && close.z < 0.5 && close.x != PIPE;
        float solidNear = close.y > 0.0 ? (ground ? 0.92 : 0.45) : 0.0;
        vec3 light = mix(vec3(0.34, 0.38, 0.50), vec3(0.85, 0.88, 0.90), day) + vec3(0.35, 0.10, 0.0) * dusk;
        vec3 paint = close.z > 0.5 ? recolor(vec3(0.86, 0.60, 0.24), leafAmount) * (0.75 + 0.3 * day) : vec3(0.52, 0.47, 0.44) * light;
        paint = mix(paint, vec3(0.62, 0.66, 0.74), snowCover * 0.6 * close.z);
        vec2 nl = ng - nc;
        // A few leaves blown past the camera
        for (int i = 0; i < 5; i++) {
            float n = float(i);
            float life = fallTime * (0.045 + 0.02 * hash(vec2(n, 41.0))) + hash(vec2(n, 43.0));
            float turn = floor(life);
            if (hash(vec2(n, turn + 151.0)) < 0.7 * soaked) continue;
            float t = life - turn;
            float s = 2.4 + 1.6 * hash(vec2(n, 45.0));
            float ay = t * (grid.y + 16.0) - 8.0;
            if (abs(screen.y + view.y * 11.0 - ay - 2.0) > 3.0) continue;
            vec2 at = vec2((hash(vec2(n, turn)) * 1.2 - 0.1) * grid.x - (t - 0.5) * 60.0 * (0.4 + slant * 2.0) + 5.0 * sin(t * 17.0 + n), ay);
            vec2 d = (screen + view * 11.0 - at) / s;
            if (d.x > 0.0 && d.x < 1.0 && d.y > 0.0 && d.y < 1.0 && close.y == 0.0) {
                close = vec3(15.0 + floor(hash(vec2(n, turn + 9.0)) * 12.0), 0.62, 1.0);
                paint = recolor(vec3(0.95, 0.70, 0.32), leafAmount) * (0.8 + 0.3 * day);
                nl = d;
            }
        }
        if (close.y > 0.0) {
            vec2 nx = dFdx(screen) / vec2(glyphs, 1.0) * 1.35; // softer than the rest: out of focus
            vec2 ny = dFdy(screen) / vec2(glyphs, 1.0) * 1.35;
            float mark = close.x > glyphs - 0.5 ? 0.0 : textureGrad(atlas, vec2((close.x + clamp(nl.x, 0.06, 0.94)) / glyphs, nl.y), nx, ny).r;
            color *= 1.0 - solidNear;
            color = mix(color, paint * close.y * 0.46 * (1.0 - 0.5 * fog), mark);
        }
    }
    color += (hash(floor(g0 * 16.0)) - 0.5) / 255.0 * step(0.0005, lum + glow.r); // hides banding
    fragColor = vec4(clamp(color, 0.0, 1.0), 1.0) * qt_Opacity;
}
