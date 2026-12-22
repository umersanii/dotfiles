#version 440
// Pre-baked ASCII animation: every frame is a grid of characters stored as a
// tile in three sprite sheets (glyph index, colour, half-resolution glow).
// Compile: /usr/lib/qt6/bin/qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o ascii-animation.frag.qsb ascii-animation.frag

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    float phase;    // position in frames, fractional
    float frames;
    float fallTime; // seconds, drives rain and snow
    float rain;     // 0..1
    float snow;     // 0..1
    float cloud;    // 0..1, dims the stars
    float slant;    // rain drift, cells sideways per row
    float glyphs;
    vec2 grid;   // cells across, down
    vec2 tiles;  // frames across, down in the sheets
};

layout(binding = 1) uniform sampler2D glyphSheet;
layout(binding = 2) uniform sampler2D colorSheet;
layout(binding = 3) uniform sampler2D glowSheet;
layout(binding = 4) uniform sampler2D atlas;

// Glyph indices in the atlas
const float DOT = 0.0;
const float STAR = 4.0;
const float PLUS = 5.0;
const float SLASH = 6.0;
const float PIPE = 8.0;
const float GROUND = 0.88; // where rain and snow land, fraction of height

vec2 sheetUv(vec2 cell, vec2 size, float frame) {
    vec2 tile = vec2(mod(frame, tiles.x), floor(frame / tiles.x + 0.0001));
    return (tile + (clamp(cell, vec2(0.0), size - 1.0) + 0.5) / size) / tiles;
}

vec3 glowFrame(vec2 cell, float frame) {
    vec3 g = texture(glowSheet, sheetUv(cell, grid * 0.5, frame)).rgb;
    return g * g; // stored as sqrt for precision in the darks
}

vec3 glowAt(vec2 cell) {
    float f0 = floor(phase);
    return mix(glowFrame(cell, f0), glowFrame(cell, mod(f0 + 1.0, frames)), phase - f0);
}

float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

void main() {
    vec2 g = qt_TexCoord0 * grid;
    vec2 cell = min(floor(g), grid - 1.0);
    vec2 local = g - cell;

    // Each cell moves to the next frame at its own moment, so slow wind looks
    // like drifting characters instead of a low frame rate
    float f0 = floor(phase);
    float frame = mod(f0 + step(hash(cell + 7.0), phase - f0), frames);
    float idx = floor(texture(glyphSheet, sheetUv(cell, grid, frame)).r * 255.0 + 0.5);
    vec3 tint = texture(colorSheet, sheetUv(cell, grid, frame)).rgb;

    // Clouds: stars are the grey dots, pluses and asterisks
    float hi = max(tint.r, max(tint.g, tint.b));
    float grey = step(hi - min(tint.r, min(tint.g, tint.b)), 0.2 * hi + 0.03);
    bool star = grey > 0.5 && (idx == DOT || idx == STAR || idx == PLUS);
    if (star) tint *= 1.0 - 0.85 * cloud;

    // Rain and snow fall only through open sky, so they pass behind the tree
    if ((star || idx > glyphs - 0.5) && cell.y < grid.y * GROUND) {
        float col = floor(cell.x + cell.y * slant);
        float h = hash(vec2(col, 3.0));
        float travel = cell.y - fallTime * (28.0 + 14.0 * h) - h * 200.0;
        float drop = mod(travel, 26.0);
        if (rain > 0.01 && drop > 23.0 && hash(vec2(col, floor(travel / 26.0))) < rain * 0.55) {
            idx = slant > 0.25 ? SLASH : PIPE;
            tint = vec3(0.54) * (drop - 22.0) / 4.0;
        }
        float sway = floor(1.5 * sin(fallTime * 0.7 + cell.y * 0.15));
        col = floor(cell.x + cell.y * slant * 0.6 + sway);
        h = hash(vec2(col, 11.0));
        travel = floor(cell.y - fallTime * (3.0 + 3.0 * h) - h * 200.0);
        if (snow > 0.01 && mod(travel, 12.0) < 0.5 && hash(vec2(col, floor(travel / 12.0) + 0.5)) < snow * 0.6) {
            idx = h > 0.5 ? STAR : DOT;
            tint = vec3(0.55 + 0.4 * h);
        }
    }
    // Gradients from the continuous coordinate: the atlas UV jumps at cell edges.
    // 0.7 biases towards the sharper mip.
    vec2 gx = dFdx(g) / vec2(glyphs, 1.0) * 0.7;
    vec2 gy = dFdy(g) / vec2(glyphs, 1.0) * 0.7;
    float lx = clamp(local.x, 0.04, 0.96); // keep neighbouring glyphs out
    float ink = textureGrad(atlas, vec2((min(idx, glyphs - 1.0) + lx) / glyphs, local.y), gx, gy).r;
    ink *= step(idx, glyphs - 0.5);
    vec3 color = tint * ink;

    // Glow: smooth interpolation between the coarse glow cells
    vec2 p = g * 0.5 - 0.5;
    vec2 b = floor(p);
    vec2 f = p - b;
    f = f * f * (3.0 - 2.0 * f);
    vec3 glow = mix(mix(glowAt(b), glowAt(b + vec2(1.0, 0.0)), f.x),
                    mix(glowAt(b + vec2(0.0, 1.0)), glowAt(b + vec2(1.0, 1.0)), f.x), f.y);

    // Star glow fades with clouds; the canopy keeps its own light
    float canopy = 1.0 - smoothstep(0.8, 1.15, length((qt_TexCoord0 - vec2(0.49, 0.40)) / vec2(0.31, 0.30)));
    glow *= 1.0 - 0.85 * cloud * (1.0 - canopy) * step(g.y, grid.y * 0.84);

    float dither = (hash(floor(g * 16.0)) - 0.5) / 255.0; // hides banding in the glow
    fragColor = vec4(clamp(color + glow + dither, 0.0, 1.0), 1.0) * qt_Opacity;
}
