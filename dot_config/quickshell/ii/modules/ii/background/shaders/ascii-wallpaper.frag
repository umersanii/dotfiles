#version 440
// Pre-baked ASCII animation placed in a live scene: sky, sun, moon, clouds, rain, snow, fog, storms.
// Every animation frame is a grid of characters stored as a tile in three sprite
// sheets (glyph index, colour, half-resolution glow). The scene is drawn with the
// same characters and only in cells the animation leaves open, so it sits behind.
// Compile: /usr/lib/qt6/bin/qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o ascii-wallpaper.frag.qsb ascii-wallpaper.frag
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

const float HORIZON = 0.865; // fraction of height
const float ASPECT = 0.6667; // cell width / height
const float SUN_R = 5.0;     // radii in rows
const float MOON_R = 4.6;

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

float glyphAt(vec2 cell) {
    return floor(texture(glyphSheet, sheetUv(cell, grid, frameOf(cell))).r * 255.0 + 0.5);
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

// Column of the lightning bolt in a given row
float boltX(float row) {
    float x = (0.08 + 0.84 * hash(vec2(boltSeed, 1.7))) * grid.x;
    return x + (noise(vec2(row * 0.16, boltSeed)) - 0.5) * 26.0 + (noise(vec2(row * 0.6, boltSeed + 5.0)) - 0.5) * 7.0;
}

void main() {
    vec2 g = qt_TexCoord0 * grid;
    vec2 cell = min(floor(g), grid - 1.0);
    vec2 local = g - cell;
    vec2 centre = cell + 0.5;

    float day = smoothstep(-0.14, 0.22, sunAlt);   // twilight to full daylight
    float night = 1.0 - smoothstep(-0.2, 0.02, sunAlt);
    float dusk = exp(-pow((sunAlt - 0.02) / 0.15, 2.0));
    float overcast = smoothstep(0.4, 0.9, cloud);

    float idx = glyphAt(cell);
    vec3 tint = texture(colorSheet, sheetUv(cell, grid, frameOf(cell))).rgb;

    // Letters are leaves; strokes are bark, unless they are as yellow as a leaf
    float leaf = idx < glyphs - 0.5 ? max(step(14.5, idx), step(11.5, idx) * step(0.74 * tint.r, tint.g)) : 0.0;
    float onGround = step(grid.y * HORIZON, cell.y);
    tint = recolor(tint, leafAmount * leaf * (1.0 - 0.45 * onGround)); // fallen leaves stay browner

    // --- Sky colour behind everything ---
    float h = clamp(qt_TexCoord0.y / HORIZON, 0.0, 1.0); // 0 zenith, 1 horizon
    vec3 blue = mix(vec3(0.030, 0.075, 0.145), vec3(0.120, 0.205, 0.285), h * h);
    blue = mix(blue, vec3(0.105, 0.115, 0.130) * (0.7 + 0.5 * h), overcast * 0.85);
    blue = mix(blue, vec3(0.300, 0.190, 0.085) * (0.45 + 0.75 * h), heat * 0.8 * (1.0 - overcast));
    vec3 sky = blue * day;
    sky += vec3(0.115, 0.125, 0.165) * flash;
    // Dawn and dusk: warm band on the horizon, strongest around the sun
    float near = exp(-pow((qt_TexCoord0.x - sun.x) * 1.7, 2.0));
    sky += vec3(0.42, 0.155, 0.045) * dusk * pow(h, 4.0) * (0.35 + 0.65 * near) * (1.0 - 0.6 * overcast);
    sky += vec3(0.090, 0.030, 0.070) * dusk * h * (1.0 - h) * 1.6 * (1.0 - 0.5 * overcast);

    vec2 toSun = (g - sun * grid) * vec2(ASPECT, 1.0);
    vec2 toMoon = (g - moon * grid) * vec2(ASPECT, 1.0);
    vec3 sunColor = mix(vec3(1.0, 0.46, 0.14), vec3(1.0, 0.86, 0.50), smoothstep(0.0, 0.45, sunAlt));
    float moonLit = 0.5 - 0.5 * cos(moonPhase * 6.28318);
    float sunUp = smoothstep(-0.12, 0.03, sunAlt);
    float moonUp = smoothstep(-0.08, 0.04, moonAlt);
    float sd = length(toSun);
    float md = length(toMoon);
    sky += sunColor * sunUp * (1.0 - 0.75 * overcast) * (0.36 * exp(-sd * sd / 60.0) + 0.13 * exp(-sd / 13.0));
    sky += vec3(0.60, 0.66, 0.78) * moonUp * moonLit * (1.0 - 0.75 * overcast) * mix(1.0, 0.25, day)
        * (0.20 * exp(-md * md / 55.0) + 0.055 * exp(-md / 13.0));

    float cloudHere = cloudAt(centre);
    vec3 cloudColor = mix(vec3(0.17, 0.18, 0.20), vec3(0.66, 0.69, 0.73), day);
    cloudColor *= 1.0 - 0.5 * overcast;
    cloudColor += vec3(0.28, 0.30, 0.38) * flash;
    cloudColor = mix(cloudColor, vec3(0.80, 0.42, 0.27), dusk * 0.6 * (1.0 - 0.6 * overcast));
    sky = mix(sky, cloudColor * 0.22, cloudAt(g) * 0.7);

    // --- Characters in the open sky ---
    bool open = idx > glyphs - 0.5;
    float hi = max(tint.r, max(tint.g, tint.b));
    bool star = !open && (idx == DOT || idx == STAR || idx == PLUS)
        && hi - min(tint.r, min(tint.g, tint.b)) < 0.2 * hi + 0.03;
    bool aboveGround = cell.y < grid.y * HORIZON;

    if (star) {
        tint *= night * (1.0 - 0.6 * overcast);
        if (day > 0.0) open = true; // fading stars give way to the day sky
    }
    if ((open || star) && aboveGround) {
        // Daytime air: faint streaks that move with the wind
        if (open && day > 0.02 && night < 0.6) {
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
        vec2 m = (centre - moon * grid) * vec2(ASPECT, 1.0) / MOON_R;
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
        vec2 s = (centre - sun * grid) * vec2(ASPECT, 1.0);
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
        for (int i = 1; i <= 4; i++) depth += solid(cell - vec2(0.0, float(i)));
        float lying = snowCover * (aboveGround ? 1.0 - depth / 4.0 * (1.15 - 0.5 * snowCover) : 0.85);
        if (solid(cell + vec2(1.0, 0.0)) + solid(cell - vec2(1.0, 0.0)) > 0.5 || !aboveGround)
            tint = mix(tint, mix(vec3(0.60, 0.63, 0.70), vec3(0.95, 0.97, 1.0), day), clamp(lying * 1.3, 0.0, 0.95));
    }

    // --- Glyph ---
    // Gradients from the continuous coordinate: the atlas UV jumps at cell edges.
    // 0.7 biases towards the sharper mip.
    vec2 gx = dFdx(g) / vec2(glyphs, 1.0) * 0.7;
    vec2 gy = dFdy(g) / vec2(glyphs, 1.0) * 0.7;
    float lx = clamp(local.x, 0.04, 0.96); // keep neighbouring glyphs out
    float ink = textureGrad(atlas, vec2((min(idx, glyphs - 1.0) + lx) / glyphs, local.y), gx, gy).r;
    ink *= step(idx, glyphs - 0.5);

    // --- Glow baked with the animation ---
    vec2 p = g * 0.5 - 0.5;
    vec2 b = floor(p);
    vec2 f = p - b;
    f = f * f * (3.0 - 2.0 * f);
    vec3 glow = mix(mix(glowAt(b), glowAt(b + vec2(1.0, 0.0)), f.x),
                    mix(glowAt(b + vec2(0.0, 1.0)), glowAt(b + vec2(1.0, 1.0)), f.x), f.y);
    // Outside the canopy it belongs to the stars
    float canopy = 1.0 - smoothstep(0.8, 1.15, length((qt_TexCoord0 - vec2(0.49, 0.40)) / vec2(0.31, 0.30)));
    glow = recolor(glow, leafAmount * (1.0 - 0.45 * onGround)); // star glow is grey, so it stays as it is
    float isSky = (1.0 - canopy) * step(g.y, grid.y * 0.84);
    glow *= 1.0 - isSky * (1.0 - night * (1.0 - 0.85 * cloud));

    // Foliage and bark block the sky; single falling leaves do not
    float body = smoothstep(0.35, 0.9, (solid(cell) * 2.0 + solid(cell + vec2(1.0, 0.0)) + solid(cell - vec2(1.0, 0.0))
        + solid(cell + vec2(0.0, 1.0)) + solid(cell - vec2(0.0, 1.0))) / 6.0);
    body = max(body, smoothstep(0.02, 0.10, max(glow.r, glow.b)) * canopy);
    vec3 earth = vec3(0.050, 0.034, 0.020) * day + vec3(0.05, 0.018, 0.008) * dusk;
    vec3 back = sky * (1.0 - 0.8 * body);

    earth = mix(earth, vec3(0.13, 0.14, 0.16) * (0.35 + 0.65 * day), snowCover * 0.8);
    back = mix(back, earth, smoothstep(HORIZON - 0.012, HORIZON + 0.008, qt_TexCoord0.y));

    // Fog: slow banks, thickest near the ground, in front of everything
    if (fog > 0.0) {
        vec2 q = vec2(g.x - drift * 0.6, g.y * 2.4);
        float bank = noise(q * 0.022 + 5.0) * 0.6 + noise(q * 0.06 + 23.0) * 0.4;
        float thick = clamp(fog * (0.50 + 0.60 * bank) * mix(0.70, 1.15, smoothstep(0.1, 0.85, qt_TexCoord0.y)), 0.0, 0.92);
        vec3 fogColor = mix(vec3(0.075, 0.080, 0.090), vec3(0.265, 0.280, 0.300), day) + vec3(0.10, 0.045, 0.02) * dusk;
        back = mix(back, fogColor, thick);
        glow *= 1.0 - 0.8 * thick;
        tint = mix(tint, fogColor * 1.45, thick * 0.85);
    }

    float lum = dot(back, vec3(0.3333));
    vec3 color = mix(back + glow * (1.0 - 0.35 * day), tint + back * 0.4, ink) + glow * ink * 0.5;
    color += (hash(floor(g * 16.0)) - 0.5) / 255.0 * step(0.0005, lum + glow.r); // hides banding
    fragColor = vec4(clamp(color, 0.0, 1.0), 1.0) * qt_Opacity;
}
