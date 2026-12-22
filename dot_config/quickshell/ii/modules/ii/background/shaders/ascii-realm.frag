#version 440
// Pre-baked ASCII animation placed in a live scene: sky, sun, moon, clouds, rain, snow, fog, storms.
// Every animation frame is a grid of characters stored as a tile in three sprite
// sheets (glyph index, colour, half-resolution glow). The scene is drawn with the
// same characters and only in cells the animation leaves open, so it sits behind.
// Compile: /usr/lib/qt6/bin/qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o ascii-realm.frag.qsb ascii-realm.frag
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
const float V = 13.0;
const float ASPECT = 0.6667; // cell width / height
const float SUN_R = 5.0;     // radii in rows
const float MOON_R = 4.6;

// Layout of the water scenes, in rows and columns of the grid
vec2 base() { return scene < 1.5 ? vec2(120.0, 71.0) : scene < 2.5 ? vec2(120.0, 85.0) : vec2(120.0, 71.0); }
float zoom() { return scene < 1.5 ? 0.95 : scene < 2.5 ? 1.42 : 1.2; }
float horizonRow() { return scene < 0.5 ? HORIZON * grid.y : scene < 1.5 ? 68.0 : scene < 2.5 ? 79.0 : 75.0; }
float shoreRow() { return scene < 1.5 ? 74.0 : scene < 2.5 ? 88.0 : 84.0; } // where the island meets the water

// Position in the baked animation shown at a position on screen. The trunk's foot is at (129, 86).
vec2 toSource(vec2 p) {
    if (scene < 0.5) return p;
    p -= base();
    if (scene > 2.5) {
        // Full height, a wider crown, and a trunk that swells towards the ground
        p.y += 86.0;
        float swell = 1.0 + 0.85 * smoothstep(54.0, 84.0, p.y);
        float ax = abs(p.x);
        ax = ax < 22.0 ? ax / swell : ax - 22.0 + 22.0 / swell; // only the trunk, not the branch tips
        p.x = sign(p.x) * ax / 1.2 + 129.0;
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

vec3 glowAt(vec2 cell) {
    float f0 = floor(phase);
    return mix(glowFrame(cell, f0), glowFrame(cell, mod(f0 + 1.0, frames)), phase - f0);
}

// Each cell moves to the next frame at its own moment, so slow wind looks like
// drifting characters instead of a low frame rate
float frameOf(vec2 cell) {
    float f0 = floor(phase);
    return mod(f0 + step(hash(cell + 7.0), phase - f0), frames);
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

float cloudAt(vec2 cell) {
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
    if (scene < 2.5 || t < 0.0 || t > 1.15 || abs(dx) > 86.0) return vec3(0.0);
    vec3 hit = vec3(0.0);
    for (int i = 0; i < 12; i++) {
        float n = float(i);
        float side = (n - 5.5) / 5.5 + (hash(vec2(n, 4.0)) - 0.5) * 0.12;
        float spread = side * abs(side) * 62.0 + side * 6.0;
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

void main() {
    // Screen position. In the water scenes the sky (g, cell, uv) and the tree (tg, tc)
    // are looked up at mirrored positions, each around its own waterline.
    vec2 g0 = qt_TexCoord0 * grid;
    vec2 cell0 = min(floor(g0), grid - 1.0);
    vec2 local = g0 - cell0;
    float horizon = horizonRow();
    float shore = shoreRow();
    bool wet = scene > 0.5 && cell0.y >= horizon;
    bool mirrored = scene > 0.5 && cell0.y >= shore;
    vec2 g = g0;
    vec2 tg = g0;
    vec2 tc = cell0;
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
    vec2 cell = clamp(floor(g), vec2(0.0), grid - 1.0);
    vec2 centre = cell + 0.5;
    vec2 uv = g / grid;
    // The arc of sun and moon ends at this scene's horizon
    float arc = (horizon / grid.y - 0.10) / 0.735;
    vec2 sunAtPos = scene < 0.5 ? sun : vec2(sun.x, horizon / grid.y - (0.865 - sun.y) * arc);
    vec2 moonAtPos = scene < 0.5 ? moon : vec2(moon.x, horizon / grid.y - (0.865 - moon.y) * arc);

    float day = smoothstep(-0.14, 0.22, sunAlt);   // twilight to full daylight
    float night = 1.0 - smoothstep(-0.2, 0.02, sunAlt);
    float dusk = exp(-pow((sunAlt - 0.02) / 0.15, 2.0));
    float overcast = smoothstep(0.4, 0.9, cloud);

    float idx = glyphAt(tc);
    vec2 sc = floor(toSource(tc + 0.5));
    vec3 tint = texture(colorSheet, sheetUv(sc, grid, frameOf(sc))).rgb;
    float land = landAt(tc);

    // Letters are leaves; strokes are bark, unless they are as yellow as a leaf
    float leaf = idx < glyphs - 0.5 ? max(step(14.5, idx), step(11.5, idx) * step(0.74 * tint.r, tint.g)) : 0.0;
    float onGround = scene < 0.5 ? step(grid.y * HORIZON, cell.y) : land > 0.0 ? 1.0 : 0.0;
    tint = recolor(tint, leafAmount * leaf * (1.0 - 0.45 * onGround)); // fallen leaves stay browner

    // --- Sky colour behind everything ---
    float h = clamp(g.y / horizon, 0.0, 1.0); // 0 zenith, 1 horizon
    vec3 blue = mix(vec3(0.030, 0.075, 0.145), vec3(0.120, 0.205, 0.285), h * h);
    blue = mix(blue, vec3(0.105, 0.115, 0.130) * (0.7 + 0.5 * h), overcast * 0.85);
    blue = mix(blue, vec3(0.300, 0.190, 0.085) * (0.45 + 0.75 * h), heat * 0.8 * (1.0 - overcast));
    vec3 sky = blue * day;
    sky += vec3(0.115, 0.125, 0.165) * flash;
    // Dawn and dusk: warm band on the horizon, strongest around the sun
    float near = exp(-pow((uv.x - sun.x) * 1.7, 2.0));
    sky += vec3(0.42, 0.155, 0.045) * dusk * pow(h, 4.0) * (0.35 + 0.65 * near) * (1.0 - 0.6 * overcast);
    sky += vec3(0.090, 0.030, 0.070) * dusk * h * (1.0 - h) * 1.6 * (1.0 - 0.5 * overcast);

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

    float cloudHere = cloudAt(centre);
    vec3 cloudColor = mix(vec3(0.17, 0.18, 0.20), vec3(0.66, 0.69, 0.73), day);
    cloudColor *= 1.0 - 0.5 * overcast;
    cloudColor += vec3(0.28, 0.30, 0.38) * flash;
    cloudColor = mix(cloudColor, vec3(0.80, 0.42, 0.27), dusk * 0.6 * (1.0 - 0.6 * overcast));
    sky = mix(sky, cloudColor * 0.22, cloudAt(g) * 0.7);
    // Far mountains, pale with distance
    vec3 far = vec3(0.012, 0.015, 0.024) + vec3(0.070, 0.105, 0.145) * day + vec3(0.10, 0.040, 0.050) * dusk + vec3(0.05, 0.055, 0.075) * flash
        + vec3(0.030, 0.034, 0.044) * moonUp * moonLit * night;
    far = mix(far, vec3(dot(far, vec3(0.3333))) * 0.75, overcast * 0.85);
    float crest = scene > 0.5 ? horizon - ridge(g.x) : 1e4;
    float mountain = smoothstep(crest - 0.4, crest + 0.4, g.y);
    sky = mix(sky, mix(far, far * 1.7 + 0.004, smoothstep(crest, horizon, g.y)), mountain);

    // --- Characters in the open sky ---
    bool open = idx > glyphs - 0.5;
    float hi = max(tint.r, max(tint.g, tint.b));
    bool star = !open && (idx == DOT || idx == STAR || idx == PLUS)
        && hi - min(tint.r, min(tint.g, tint.b)) < 0.2 * hi + 0.03;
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

    if (star) {
        tint *= night * (1.0 - 0.6 * overcast);
        if (day > 0.0) open = true; // fading stars give way to the day sky
    }
    if ((open || star) && aboveGround) {
        // Daytime air: faint streaks that move with the wind
        if (wet) {
            if (open) idx = NONE;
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
                float reach = SUN_R + 3.6 + 0.8 * sin(fallTime * 0.8 + floor(a * 1.2732) * 2.1);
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
        float col = floor(cell.x + cell.y * slant);
        float k = hash(vec2(col, 3.0));
        float travel = cell.y - fallTime * (28.0 + 14.0 * k) - k * 200.0;
        float drop = mod(travel, 26.0);
        float streak = rain < 0.45 ? 1.0 : 3.0 + step(0.75, rain); // drizzle, rain, downpour
        if (rain > 0.01 && drop > 26.0 - streak && hash(vec2(col, floor(travel / 26.0))) < rain * (rain < 0.45 ? 1.6 : 0.55)) {
            idx = rain < 0.45 ? COLON : slant > 0.25 ? SLASH : PIPE;
            tint = mix(vec3(0.54), vec3(0.85, 0.90, 0.95), day) * (rain < 0.45 ? 0.85 : (drop - 25.0 + streak) / (streak + 1.0));
        }
        float stone = hash(vec2(cell.x, 31.0));
        travel = floor(cell.y - fallTime * (38.0 + 14.0 * stone) - stone * 200.0);
        if (hail > 0.01 && mod(travel, 20.0) < 0.5 && hash(vec2(cell.x, floor(travel / 20.0))) < hail * 0.5) {
            idx = stone > 0.5 ? O : ZERO;
            tint = vec3(0.92, 0.95, 1.0);
        }
        float sway = floor(1.5 * sin(fallTime * 0.7 + cell.y * 0.15));
        col = floor(cell.x + cell.y * slant * 0.6 + sway);
        k = hash(vec2(col, 11.0));
        travel = floor(cell.y - fallTime * (3.0 + 3.0 * k) - k * 200.0);
        if (snow > 0.01 && mod(travel, 12.0) < 0.5 && hash(vec2(col, floor(travel / 12.0) + 0.5)) < snow * 0.6) {
            idx = k > 0.5 ? STAR : DOT;
            tint = vec3(0.6 + 0.4 * k);
        }
    } else if (open && !aboveGround) {
        // Splashes, bouncing hail and settled snow on the ground
        float tick = floor(fallTime * 9.0);
        if (cell.y < grid.y * 0.93) {
            if (hash(cell + tick) < max(rain * 0.07, hail * 0.08)) {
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
        tint += vec3(0.16, 0.17, 0.22) * flash;
        // Snow settles on whatever is open to the sky: branch tips first, then further in
        float depth = 0.0;
        for (int i = 1; i <= 4; i++) depth += solid(tc - vec2(0.0, float(i)));
        float lying = snowCover * (aboveGround ? 1.0 - depth / 4.0 * (1.15 - 0.5 * snowCover) : 0.85);
        if (fallAt(tc) > 0.0 && land > 0.0) lying = 0.0;
        if (land > 2.6) lying *= 0.35;
        if (solid(tc + vec2(1.0, 0.0)) + solid(tc - vec2(1.0, 0.0)) > 0.5 || !aboveGround)
            tint = mix(tint, mix(vec3(0.60, 0.63, 0.70), vec3(0.95, 0.97, 1.0), day), clamp(lying * 1.3, 0.0, 0.95));
    }

    // --- Water surface ---
    bool surface = wet && (mirrored || open || star || (extra == 0.0 && solid(tc) < 0.5));
    float sparkle = 0.0;
    if (surface) {
        float seen = idx < glyphs - 0.5 ? 1.0 : 0.0;
        tint *= mix(0.78, 0.50, depth0 / (grid.y - horizon)) * (solid(tc) < 0.5 ? 1.0 - 0.45 * overcast : 1.0);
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
        bool shaded = mirrored && seen > 0.5 && solid(tc) + extra > 0.5;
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
    // Gradients from the continuous coordinate: the atlas UV jumps at cell edges.
    // 0.7 biases towards the sharper mip.
    vec2 gx = dFdx(g0) / vec2(glyphs, 1.0) * 0.7;
    vec2 gy = dFdy(g0) / vec2(glyphs, 1.0) * 0.7;
    float lx = clamp(local.x, 0.04, 0.96); // keep neighbouring glyphs out
    float ink = textureGrad(atlas, vec2((min(idx, glyphs - 1.0) + lx) / glyphs, local.y), gx, gy).r;
    ink *= step(idx, glyphs - 0.5);

    // --- Glow baked with the animation ---
    vec2 src = toSource(tg);
    vec2 p = src * 0.5 - 0.5;
    vec2 b = floor(p);
    vec2 f = p - b;
    f = f * f * (3.0 - 2.0 * f);
    vec3 glow = mix(mix(glowAt(b), glowAt(b + vec2(1.0, 0.0)), f.x),
                    mix(glowAt(b + vec2(0.0, 1.0)), glowAt(b + vec2(1.0, 1.0)), f.x), f.y);
    // Outside the canopy it belongs to the stars
    float canopy = 1.0 - smoothstep(0.8, 1.15, length((src / grid - vec2(0.49, 0.40)) / vec2(0.31, 0.30)));
    glow = recolor(glow, leafAmount * (1.0 - 0.45 * onGround)); // star glow is grey, so it stays as it is
    float isSky = (1.0 - canopy) * step(src.y, grid.y * 0.84);
    if (scene > 0.5) glow *= (1.0 - smoothstep(79.0, 84.0, src.y)) * (mirrored ? 0.55 : wet ? mix(0.3, 1.0, canopy) : 1.0);
    glow *= 1.0 - isSky * (1.0 - night * (1.0 - 0.85 * cloud));

    // Foliage and bark block the sky; single falling leaves do not
    float body = smoothstep(0.35, 0.9, (solid(tc) * 2.0 + solid(tc + vec2(1.0, 0.0)) + solid(tc - vec2(1.0, 0.0))
        + solid(tc + vec2(0.0, 1.0)) + solid(tc - vec2(0.0, 1.0))) / 6.0);
    body = max(body, smoothstep(0.02, 0.10, max(glow.r, glow.b)) * canopy);
    vec3 earth = vec3(0.050, 0.034, 0.020) * day + vec3(0.05, 0.018, 0.008) * dusk;
    if (wet) sky = sky * 0.72 + vec3(0.004, 0.008, 0.013) + vec3(0.004, 0.016, 0.022) * day;
    vec3 back = sky * (1.0 - 0.8 * max(body, extra * 0.6));
    back += sparkle * tint;

    earth = mix(earth, vec3(0.13, 0.14, 0.16) * (0.35 + 0.65 * day), snowCover * 0.8);
    if (scene < 0.5) {
        back = mix(back, earth, smoothstep(HORIZON - 0.012, HORIZON + 0.008, qt_TexCoord0.y));
    } else {
        if (land > 0.0) back = mix(back, earth * (land > 2.6 ? 0.6 : 1.0), mirrored ? 0.5 : 0.9);
        // Haze over the far shore, spray below the falls
        vec3 haze = vec3(0.020, 0.023, 0.030) + vec3(0.085, 0.105, 0.120) * day + vec3(0.09, 0.035, 0.012) * dusk;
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
        vec3 fogColor = mix(vec3(0.075, 0.080, 0.090), vec3(0.265, 0.280, 0.300), day) + vec3(0.10, 0.045, 0.02) * dusk;
        back = mix(back, fogColor, thick);
        glow *= 1.0 - 0.8 * thick;
        tint = mix(tint, fogColor * 1.45, thick * 0.85);
    }

    float lum = dot(back, vec3(0.3333));
    vec3 color = mix(back + glow * (1.0 - 0.35 * day), tint + back * 0.4, ink) + glow * ink * 0.5;
    color += (hash(floor(g0 * 16.0)) - 0.5) / 255.0 * step(0.0005, lum + glow.r); // hides banding
    fragColor = vec4(clamp(color, 0.0, 1.0), 1.0) * qt_Opacity;
}
