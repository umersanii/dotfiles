#version 440
// Second half of the bloom: spreads the bright parts and adds them to the picture as light.
// Compile like ascii-featherlight.frag. The mipmaps of `bright` are the blur: each level is
// twice as wide as the one before.

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    float strength;
};

layout(binding = 1) uniform sampler2D bright; // ascii-bloom-bright.frag
layout(binding = 2) uniform sampler2D soft;   // .g: depth inside the tree

// Smooth (B-spline) lookup, so the coarse levels do not show their squares
vec3 smoothly(vec2 uv, float level) {
    vec2 size = floor(vec2(320.0, 200.0) / exp2(level)); // of brightPicture in AsciiAnimation.qml
    vec2 p = uv * size - 0.5;
    vec2 f = fract(p);
    p -= f;
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
    vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
    vec2 w3 = f3 / 6.0;
    vec2 w2 = 1.0 - w0 - w1 - w3;
    vec2 a = w0 + w1, b = w2 + w3;
    vec2 ua = (p - 0.5 + w1 / a) / size, ub = (p + 1.5 + w3 / b) / size;
    return (textureLod(bright, ua, level).rgb * a.x + textureLod(bright, vec2(ub.x, ua.y), level).rgb * b.x) * a.y
         + (textureLod(bright, vec2(ua.x, ub.y), level).rgb * a.x + textureLod(bright, ub, level).rgb * b.x) * b.y;
}

void main() {
    vec3 c = 0.50 * smoothly(qt_TexCoord0, 1.0) + 0.60 * smoothly(qt_TexCoord0, 2.0)
           + 0.50 * smoothly(qt_TexCoord0, 3.0) + 0.35 * smoothly(qt_TexCoord0, 4.0);
    // Levels off: notes and stars get a halo, yet the sun and moon keep their characters
    float light = max(c.r, max(c.g, c.b));
    c *= 0.26 * (1.0 - exp(-3.5 * light)) / max(light, 0.0001);
    c *= strength * mix(1.0, 0.45, texture(soft, qt_TexCoord0).g); // the gaps between leaves stay dark
    float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
    c += (grain - 0.5) / 255.0 * step(0.001, c); // hides banding
    fragColor = vec4(max(c, 0.0), 0.0) * qt_Opacity; // no alpha: only adds light
}
