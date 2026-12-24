#version 440
// First half of the bloom: keeps what is bright in a small copy of the finished picture.
// Compile like ascii-featherlight.frag; ascii-bloom.frag spreads the result.

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
};

layout(binding = 1) uniform sampler2D picture;
layout(binding = 2) uniform sampler2D soft; // .g: depth inside the tree

void main() {
    vec2 px = 1.0 / vec2(640.0, 400.0); // of smallPicture in AsciiAnimation.qml
    // Two things glow: what is very bright, and what stands out from its surroundings, like
    // a star or a note. A pale sky or a bank of clouds is neither.
    vec3 wide = textureLod(picture, qt_TexCoord0, 4.0).rgb;
    float around = max(wide.r, max(wide.g, wide.b));
    vec3 c = vec3(0.0);
    for (int y = -1; y <= 1; y += 2) for (int x = -1; x <= 1; x += 2) {
        vec3 one = texture(picture, qt_TexCoord0 + 0.5 * vec2(float(x), float(y)) * px).rgb;
        float light = max(one.r, max(one.g, one.b));
        c += 0.25 * one * max(smoothstep(0.42, 0.74, light), 8.0 * smoothstep(0.08, 0.40, light - around));
    }
    // The crown is large and white: at full strength its light would wash out its own leaves
    c *= mix(1.0, 0.30, smoothstep(0.0, 0.5, texture(soft, qt_TexCoord0).g));
    fragColor = vec4(c, 1.0);
}
