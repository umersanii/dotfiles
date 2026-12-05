#version 440
// Live ASCII rendering of the wallpaper.
// Each cell samples the wallpaper (displaced by a wind field), maps brightness
// to a glyph from the atlas, then adds shimmer, glyph scramble and rain.
// Compile: /usr/lib/qt6/bin/qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o ascii.frag.qsb ascii.frag

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    float time;
    vec2 resolution;   // item size in px
    vec2 cellSize;     // cell size in px
    float glyphCount;
    float wind;        // displacement strength, in cells
    float rain;        // 0 = off, 1 = on
    float brightness;
};

layout(binding = 1) uniform sampler2D source;
layout(binding = 2) uniform sampler2D atlas;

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
    const vec3 W = vec3(0.2126, 0.7152, 0.0722);
    float L  = dot(texture(source, uv).rgb, W);
    float Ll = dot(texture(source, uv - vec2(px.x, 0.0)).rgb, W);
    float Lr = dot(texture(source, uv + vec2(px.x, 0.0)).rgb, W);
    float Lu = dot(texture(source, uv - vec2(0.0, px.y)).rgb, W);
    float Ld = dot(texture(source, uv + vec2(0.0, px.y)).rgb, W);
    // Edges outline the subject; lifted tones keep dark areas readable
    float edge = length(vec2(Lr - Ll, Ld - Lu));
    float lum = clamp(pow(smoothstep(0.02, 0.75, L), 0.75) + edge * 1.8, 0.0, 1.0);

    // Shimmer: each cell's brightness jitters a few times per second
    float tick = floor(time * 6.0);
    lum *= 0.88 + 0.24 * hash(cell + tick);

    // Rain: some columns carry a falling drop with a fading tail
    float colSeed = hash(vec2(cell.x, 3.1));
    float speed = 0.1 + colSeed * 0.12;                       // screen heights per second
    float headY = fract(colSeed * 7.0 + time * speed) * (grid.y + 30.0) - 15.0;
    float d = cell.y - headY;
    float tail = (d <= 0.0 && d > -12.0) ? (1.0 + d / 12.0) : 0.0;
    lum = max(lum, tail * step(0.6, colSeed) * rain * 0.75);

    // Glyph: brightness -> index, with occasional random scramble
    float idx = floor(clamp(lum, 0.0, 1.0) * (glyphCount - 1.0) + 0.5);
    if (lum > 0.1 && hash(cell * 1.7 + tick * 0.37) > 0.985)
        idx = 1.0 + floor(hash(cell + tick) * (glyphCount - 1.0));

    float ink = texture(atlas, vec2((idx + local.x) / glyphCount, local.y)).r;
    float tone = mix(0.35, 1.0, clamp(lum, 0.0, 1.0)) * brightness;
    fragColor = vec4(vec3(tone * ink), 1.0) * qt_Opacity;
}
