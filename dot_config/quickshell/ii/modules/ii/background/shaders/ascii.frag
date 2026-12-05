#version 440
// Live ASCII rendering of the wallpaper.
// With a subject mask: the subject is a dense field of glyphs (detail
// stretched so dark figures read bright) with a bright rim, on a near-black
// background of faint sparse glyphs. Without a mask: plain brightness ramp.
// Motion: a wind field displaces where each cell samples, plus flicker.
// Compile: /usr/lib/qt6/bin/qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o ascii.frag.qsb ascii.frag

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    float time;
    vec2 resolution;   // item size in px
    vec2 cellSize;     // cell size in px
    float wind;        // displacement strength, in cells
    float brightness;
    float background;  // how much of the non-subject scene shows (0-1)
    float hasMask;     // 1 = use the mask texture
};

layout(binding = 1) uniform sampler2D source;
layout(binding = 2) uniform sampler2D atlas;
layout(binding = 3) uniform sampler2D mask;

const float GLYPHS = 10.0; // RAMP in scripts/ascii/make_atlas.py

float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float lum(vec2 uv) {
    return dot(texture(source, clamp(uv, 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
    vec2 grid = resolution / cellSize;
    vec2 pix = qt_TexCoord0 * resolution;
    vec2 cell = floor(pix / cellSize);
    vec2 local = fract(pix / cellSize);

    // Wind: gusts travel left to right, plus a slow row-wise sway
    float gust = noise(vec2(cell.x * 0.04 - time * 0.9, cell.y * 0.06 + time * 0.15));
    float sway = noise(vec2(cell.y * 0.03 + time * 0.35, 7.0));
    float lift = noise(cell * 0.05 + time * 0.2);
    vec2 disp = vec2((gust - 0.5) * 2.0 + (sway - 0.5), (lift - 0.5) * 0.6) * wind;
    vec2 uv = clamp((cell + 0.5 + disp) / grid, 0.0, 1.0);
    vec2 px = 1.0 / grid;

    float L = lum(uv);
    float tick = floor(time * 6.0);
    float flicker = hash(cell + tick);

    float v;    // glyph density 0-1
    float tone; // glyph brightness 0-1
    if (hasMask > 0.5) {
        float m = texture(mask, uv).r;
        // Rim: where the mask changes across neighbouring cells
        float rim = abs(texture(mask, uv + vec2(px.x, 0.0)).r - texture(mask, uv - vec2(px.x, 0.0)).r)
                  + abs(texture(mask, uv + vec2(0.0, px.y)).r - texture(mask, uv - vec2(0.0, px.y)).r);
        rim = clamp(rim, 0.0, 1.0);
        // Subject: stretch its (dark) range so folds and highlights read
        float s = smoothstep(0.0, 0.4, L);
        float vSub = 0.45 + 0.55 * s;
        float tSub = 0.5 + 0.5 * s;
        // Background: faint, sparse
        float vBg = smoothstep(0.15, 0.9, L) * 0.3 * background;
        float tBg = 0.25 * background;
        v = max(mix(vBg, vSub, m), rim);
        tone = max(mix(tBg, tSub, m), rim);
    } else {
        v = pow(smoothstep(0.02, 0.75, L), 0.75);
        tone = mix(0.35, 1.0, v);
    }

    // Flicker: brightness jitters a few times per second; rarely a glyph steps
    tone *= 0.85 + 0.3 * flicker;
    float idx = floor(clamp(v, 0.0, 1.0) * (GLYPHS - 1.0) + 0.5);
    if (idx > 0.0 && hash(cell * 1.7 + tick * 0.37) > 0.97)
        idx = clamp(idx + (flicker > 0.5 ? 1.0 : -1.0), 1.0, GLYPHS - 1.0);

    float ink = texture(atlas, vec2((idx + local.x) / GLYPHS, local.y)).r;
    fragColor = vec4(vec3(clamp(tone, 0.0, 1.0) * brightness * ink), 1.0) * qt_Opacity;
}
