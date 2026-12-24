#version 440
// The blurry parts of the meadow for ascii-featherlight.frag, drawn small and stretched there:
// red = light in the air, green = depth inside the tree. Uniforms and helpers are the same in both
// files; keep them alike.
//
// Pre-baked ASCII animation placed in a live scene: sky, sun, moon, clouds, rain, snow, fog, storms.
// Every animation frame is a grid of characters stored as a tile in three sprite
// sheets (glyph index, colour, half-resolution glow). The scene is drawn with the
// same characters and only in cells the animation leaves open, so it sits behind.
// Compile: /usr/lib/qt6/bin/qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o ascii-featherlight-soft.frag.qsb ascii-featherlight-soft.frag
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
};

layout(binding = 1) uniform sampler2D glyphSheet;
layout(binding = 2) uniform sampler2D colorSheet;
layout(binding = 3) uniform sampler2D glowSheet;
layout(binding = 4) uniform sampler2D atlas;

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

// Light that gets through the tree at a point: none through bark, a little through
// leaves, much more where the foliage is thin. The thin spots move with the wind.
float gapAt(vec2 at, float opening) {
    at.x = treeX(at);
    vec2 c = floor(at);
    if (c.y >= grid.y * HORIZON) return 0.0;
    if (c.x < 0.0 || c.y < 0.0 || c.x >= grid.x) return 1.0;
    float i = rawGlyph(c);
    if (i > glyphs - 0.5 || i == DOT || i == STAR || i == PLUS) return 1.0;
    float thin = noise(at * vec2(0.22, 0.30) + vec2(0.7 * sin(fallTime * 0.23), 60.0 + 0.4 * sin(fallTime * 0.31)));
    return (i < 14.5 ? 0.45 : 1.0) * (0.05 + 0.95 * smoothstep(0.42, 0.62, thin * 0.35 + opening * 0.65));
}

// Volumetric light. The sun stands behind the tree, so for every depth z in front of it
// the line back to the sun crosses the tree at a point between this pixel and the sun.
// Adding up the light that arrives at each depth gives real shafts and shadows in the air.
const int SLICES = 28;
float volumeAt(vec2 at, vec2 lamp, float jitter) {
    vec2 ray = (at - lamp) * vec2(ASPECT, 1.0);
    float l = length(ray);
    float low = smoothstep(0.35, 0.86, at.y / grid.y); // mist gathers near the ground
    // Openings that line up with the sun let a shaft through the whole crown
    vec2 dir = ray / max(l, 0.001);
    float opening = noise(dir * 9.0 + vec2(fallTime * 0.021, 95.0)) * 0.5 + noise(dir * 27.0 - vec2(fallTime * 0.040, 40.0)) * 0.5;
    float toTree = dot(dir, normalize((vec2(129.0, 55.0) - lamp) * vec2(ASPECT, 1.0)));
    float sum = 0.0;
    float total = 0.0;
    for (int i = 0; i < SLICES; i++) {
        float z = (float(i) + jitter) / float(SLICES);
        float w = exp(-1.3 * z);
        sum += w * gapAt(mix(at, lamp, z * 0.80), opening);
        total += w;
    }
    float lit = sum / total;
    // Drifting mist at two depths; the light only shows where there is something to catch it
    float mist = 0.55 * noise(vec2(at.x * 0.030 - drift * 0.10, at.y * 0.075 + fallTime * 0.020))
               + 0.45 * noise(vec2(at.x * 0.075 - drift * 0.22, at.y * 0.150 - fallTime * 0.035) + 33.0);
    float dust = 0.45 + 0.75 * mist + 0.35 * low + 0.6 * fog;
    // Mist scatters light mostly forward: brightest when looking towards the sun
    float scatter = (0.30 * exp(-l / 16.0) + 0.75 * exp(-l / 85.0)) * smoothstep(SUN_R * 0.5, SUN_R + 9.0, l);
    scatter *= mix(0.35, 1.0, smoothstep(-0.2, 0.7, toTree)) * (0.72 + 0.56 * opening);
    return pow(lit, 1.5) * 1.35 * dust * scatter;
}

float cloudAt(vec2 cell) {
    if (cloud < 0.005) return 0.0;
    vec2 p = vec2(cell.x - drift, cell.y * 1.9);
    float n = noise(p * 0.035) * 0.55 + noise(p * 0.085 + 17.0) * 0.3 + noise(p * 0.21 + 41.0) * 0.15;
    float edge = mix(0.78, 0.18, cloud);
    return smoothstep(edge, edge + 0.3, n) * smoothstep(0.0, 0.1, cloud)
        * (1.0 - 0.75 * smoothstep(0.45, 0.8, cell.y / grid.y));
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

void main() {
    if (scene > 0.5) { fragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    vec2 g = qt_TexCoord0 * grid;
    float overcast = smoothstep(0.4, 0.9, cloud);
    float moonLit = 0.5 - 0.5 * cos(moonPhase * 6.28318);
    bool bySun = sunAlt > -0.12;
    float power = bySun ? smoothstep(-0.12, 0.03, sunAlt) : 0.53 * smoothstep(-0.08, 0.04, moonAlt) * moonLit * smoothstep(-0.12, -0.25, sunAlt);
    float shaft = 0.0;
    if (power * (1.0 - 0.95 * overcast) > 0.01) {
        float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        shaft = volumeAt(g, (bySun ? sun : moon) * grid, grain);
    }
    fragColor = vec4(shaft, insideTree(vec2(treeX(g), g.y)), 0.0, 1.0);
}
