#version 440
// Pass 1 of the ASCII wallpaper: runs once per character cell (this item is
// grid-sized). Picks the glyph whose shape vector best matches the wallpaper
// inside the cell, and writes R = glyph index / 255, G = cell tone.
//
// Shape-vector matching after Alex Harri, "ASCII characters are not pixels":
// 6 sampling circles per cell, directional contrast against neighbouring
// cells, global contrast, then nearest glyph vector (brute force, 95 glyphs).
// Circle layout must match CIRCLES in scripts/ascii/make_atlas.py.
// Compile: /usr/lib/qt6/bin/qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o ascii-cells.frag.qsb ascii-cells.frag

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    float time;
    vec2 grid;          // cells across, down
    float cellAspect;   // cell width / height
    float wind;         // displacement strength, in cells
    float rain;         // 0 = off, 1 = on
    float contrast;     // global contrast exponent (>= 1)
    float edgeContrast; // directional contrast exponent (>= 1)
    float invert;       // 1 = dark parts of the wallpaper become bright glyphs
};

layout(binding = 1) uniform sampler2D source;
layout(binding = 2) uniform sampler2D vectors; // 95x2, see make_atlas.py

const float GLYPHS = 95.0;
const float RADIUS = 0.28; // fraction of cell width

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

float lumAt(vec2 uv) {
    return dot(texture(source, clamp(uv, 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722));
}

// Raw brightness -> ink amount.
// Normal: lift mid-greys so they carry ink.
// Invert: ink where the image is darker than its surroundings (bg), so dark
// figures against a lit background become bright, while uniformly dark areas
// (floor, shadows) stay quiet.
float shade(float x, float bg) {
    if (invert > 0.5)
        return pow(smoothstep(0.02, 0.28, bg - x) * smoothstep(0.6, 0.2, x), 0.8);
    return pow(smoothstep(0.02, 0.75, x), 0.75);
}

// Mean brightness inside a circle centred at p (cell-normalized coords of `base` cell)
float circle(vec2 base, vec2 p) {
    vec2 r = vec2(RADIUS, RADIUS * cellAspect) * 0.6;
    vec2 c = (base + p) / grid;
    vec2 rx = vec2(r.x / grid.x, 0.0);
    vec2 ry = vec2(0.0, r.y / grid.y);
    return (lumAt(c) * 2.0 + lumAt(c + rx) + lumAt(c - rx) + lumAt(c + ry) + lumAt(c - ry)) / 6.0;
}

vec3 vecAt(float i, float row) {
    return texture(vectors, vec2((i + 0.5) / GLYPHS, row * 0.5 + 0.25)).rgb;
}

void main() {
    vec2 cell = floor(qt_TexCoord0 * grid);

    // Wind: gusts travel left to right, plus a slow row-wise sway
    float gust = noise(vec2(cell.x * 0.04 - time * 0.9, cell.y * 0.06 + time * 0.15));
    float sway = noise(vec2(cell.y * 0.03 + time * 0.35, 7.0));
    float lift = noise(cell * 0.05 + time * 0.2);
    vec2 base = cell + vec2((gust - 0.5) * 2.0 + (sway - 0.5), (lift - 0.5) * 0.6) * wind;

    // Internal circles: left column sits higher than the right (staggered)
    float v[6];
    v[0] = circle(base, vec2(0.30, 0.18));
    v[1] = circle(base, vec2(0.70, 0.26));
    v[2] = circle(base, vec2(0.30, 0.46));
    v[3] = circle(base, vec2(0.70, 0.54));
    v[4] = circle(base, vec2(0.30, 0.74));
    v[5] = circle(base, vec2(0.70, 0.82));

    // External circles reach into neighbouring cells
    float e[6];
    e[0] = max(circle(base, vec2(-0.30, 0.18)), circle(base, vec2(0.30, -0.25)));
    e[1] = max(circle(base, vec2(1.30, 0.26)), circle(base, vec2(0.70, -0.18)));
    e[2] = circle(base, vec2(-0.30, 0.46));
    e[3] = circle(base, vec2(1.30, 0.54));
    e[4] = max(circle(base, vec2(-0.30, 0.74)), circle(base, vec2(0.30, 1.18)));
    e[5] = max(circle(base, vec2(1.30, 0.82)), circle(base, vec2(0.70, 1.25)));

    // Local background brightness: two rings of samples 4 and 9 cells out
    vec2 centre = (base + 0.5) / grid;
    float bg = 0.0;
    for (int k = 0; k < 8; k++) {
        float ang = float(k) * 0.785398 + 0.39;
        vec2 dir = vec2(cos(ang), sin(ang) * cellAspect);
        bg += lumAt(centre + dir * 4.0 / grid) + lumAt(centre + dir * 9.0 / grid);
    }
    bg /= 16.0;
    for (int i = 0; i < 6; i++) {
        v[i] = shade(v[i], bg);
        e[i] = shade(e[i], bg);
    }

    // Rain: some columns carry a falling drop with a fading tail
    float colSeed = hash(vec2(cell.x, 3.1));
    float speed = 0.1 + colSeed * 0.12; // screen heights per second
    float headY = fract(colSeed * 7.0 + time * speed) * (grid.y + 30.0) - 15.0;
    float d = cell.y - headY;
    float drop = ((d <= 0.0 && d > -12.0) ? (1.0 + d / 12.0) : 0.0) * step(0.6, colSeed) * rain * 0.7;

    // Shimmer: brightness jitters a few times per second
    float tick = floor(time * 6.0);
    float jitter = 0.9 + 0.2 * hash(cell + tick);

    float mean = 0.0;
    float mx = 0.0;
    for (int i = 0; i < 6; i++) {
        float x = max(v[i] * jitter, drop);
        // Directional contrast: darken where a neighbour is brighter -> crisper edges
        float m = max(max(x, e[i]), 1e-4);
        x = pow(x / m, edgeContrast) * m;
        v[i] = x;
        mean += x;
        mx = max(mx, x);
    }
    mean /= 6.0;
    // Global contrast inside the cell sharpens the shape
    mx = max(mx, 1e-4);
    for (int i = 0; i < 6; i++)
        v[i] = pow(v[i] / mx, contrast) * mx;

    // Nearest glyph by shape vector
    vec3 a = vec3(v[0], v[1], v[2]);
    vec3 b = vec3(v[3], v[4], v[5]);
    float best = 0.0;
    float bestD = 1e9;
    for (int i = 0; i < 95; i++) {
        float fi = float(i);
        vec3 da = vecAt(fi, 0.0) - a;
        vec3 db = vecAt(fi, 1.0) - b;
        float dist = dot(da, da) + dot(db, db);
        if (dist < bestD) {
            bestD = dist;
            best = fi;
        }
    }

    // Occasional glyph scramble
    if (mean > 0.08 && hash(cell * 1.7 + tick * 0.37) > 0.99)
        best = 1.0 + floor(hash(cell + tick) * (GLYPHS - 1.0));

    fragColor = vec4(best / 255.0, clamp(mean * 1.3, 0.0, 1.0), 0.0, 1.0);
}
