#version 440
// Pass 2 of the ASCII wallpaper: per pixel, read this cell's glyph + tone
// from the cell texture (pass 1, ascii-cells.frag) and draw the glyph.
// Compile: /usr/lib/qt6/bin/qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o ascii.frag.qsb ascii.frag

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    vec2 grid;
    float brightness;
};

layout(binding = 1) uniform sampler2D cells; // R = glyph index / 255, G = tone
layout(binding = 2) uniform sampler2D atlas; // 95 glyphs in one row

const float GLYPHS = 95.0;

void main() {
    vec2 g = qt_TexCoord0 * grid;
    vec2 cell = floor(g);
    vec2 local = fract(g);
    vec4 c = texture(cells, (cell + 0.5) / grid);
    float idx = floor(c.r * 255.0 + 0.5);
    // Mip level from the continuous coordinate g, not the atlas UV: the UV
    // jumps between glyphs at every cell edge, which made the GPU pick the
    // smallest mip there and draw grey grid lines (worst on low-DPI screens).
    vec2 gx = dFdx(g) / vec2(GLYPHS, 1.0);
    vec2 gy = dFdy(g) / vec2(GLYPHS, 1.0);
    float ink = textureGrad(atlas, vec2((idx + local.x) / GLYPHS, local.y), gx, gy).r;
    float tone = mix(0.35, 1.0, c.g) * brightness;
    fragColor = vec4(vec3(tone * ink), 1.0) * qt_Opacity;
}
