#version 440
// Pre-baked ASCII animation: every frame is a grid of characters stored as a
// tile in three sprite sheets (glyph index, colour, half-resolution glow).
// Compile: /usr/lib/qt6/bin/qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o ascii-anim.frag.qsb ascii-anim.frag

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    float frame;
    float glyphs;
    vec2 grid;   // cells across, down
    vec2 tiles;  // frames across, down in the sheets
};

layout(binding = 1) uniform sampler2D glyphSheet;
layout(binding = 2) uniform sampler2D colorSheet;
layout(binding = 3) uniform sampler2D glowSheet;
layout(binding = 4) uniform sampler2D atlas;

vec2 sheetUv(vec2 cell, vec2 size) {
    vec2 tile = vec2(mod(frame, tiles.x), floor(frame / tiles.x + 0.0001));
    return (tile + (clamp(cell, vec2(0.0), size - 1.0) + 0.5) / size) / tiles;
}

vec3 glowAt(vec2 cell) {
    vec3 g = texture(glowSheet, sheetUv(cell, grid * 0.5)).rgb;
    return g * g; // stored as sqrt for precision in the darks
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

    float idx = floor(texture(glyphSheet, sheetUv(cell, grid)).r * 255.0 + 0.5);
    // Gradients from the continuous coordinate: the atlas UV jumps at cell edges.
    // 0.7 biases towards the sharper mip.
    vec2 gx = dFdx(g) / vec2(glyphs, 1.0) * 0.7;
    vec2 gy = dFdy(g) / vec2(glyphs, 1.0) * 0.7;
    float lx = clamp(local.x, 0.04, 0.96); // keep neighbouring glyphs out
    float ink = textureGrad(atlas, vec2((min(idx, glyphs - 1.0) + lx) / glyphs, local.y), gx, gy).r;
    ink *= step(idx, glyphs - 0.5);
    vec3 color = texture(colorSheet, sheetUv(cell, grid)).rgb * ink;

    // Glow: smooth interpolation between the coarse glow cells
    vec2 p = g * 0.5 - 0.5;
    vec2 b = floor(p);
    vec2 f = p - b;
    f = f * f * (3.0 - 2.0 * f);
    vec3 glow = mix(mix(glowAt(b), glowAt(b + vec2(1.0, 0.0)), f.x),
                    mix(glowAt(b + vec2(0.0, 1.0)), glowAt(b + vec2(1.0, 1.0)), f.x), f.y);

    float dither = (hash(floor(g * 16.0)) - 0.5) / 255.0; // hides banding in the glow
    fragColor = vec4(clamp(color + glow + dither, 0.0, 1.0), 1.0) * qt_Opacity;
}
