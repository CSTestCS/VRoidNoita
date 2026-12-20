// Renders the mod's real GLSL (header.frag + composite.frag) in WebGL with parameters produced by
// tests/noita_mock.lua, to check placement, mirroring, layers and occlusion without running Noita.
// usage: node tests/shader_harness.js <mod_dir> <params.json> <out.png> [onTop]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
(async () => {
  const [modDir, paramsFile, out, onTop] = process.argv.slice(2);
  const header = fs.readFileSync(path.join(modDir, 'files/shader/header.frag'), 'utf8');
  const composite = fs.readFileSync(path.join(modDir, 'files/shader/composite.frag'), 'utf8');
  const params = JSON.parse(fs.readFileSync(paramsFile, 'utf8'));
  params.vroid_misc = [0, 0, 0, 0]; // WebGL uploads RGB in order (Noita delivers BGR, hence swap=1 in game)
  if (onTop === '0') params.vroid_cfg[1] = 0; // world in front
  if (process.env.DEBUG_BOX) params.vroid_misc[2] = 1;
  const atlas = fs.readFileSync(path.join(modDir, 'files/avatar_atlas.png')).toString('base64');
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setContent('<canvas id=c width=640 height=480></canvas>');
  const result = await page.evaluate(async ({ header, composite, params, atlas }) => {
    const c = document.getElementById('c');
    const gl = c.getContext('webgl', { premultipliedAlpha: false });
    const vs = 'attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }';
    // emulate the bits of post_final.frag the injected code touches
    const fs = `precision highp float;
uniform vec2 window_size; uniform vec2 world_viewport_size; uniform vec2 camera_pos;
${header}
void main() {
  vec2 tex_coord_ = gl_FragCoord.xy / window_size; // screen uv, origin bottom left (like Noita)
  vec2 world_pos = vroid_cam.xy + vec2(tex_coord_.x, 1.0 - tex_coord_.y) * vroid_cam.zw; // only for the fake terrain
  vec3 color = mix(vec3(0.25,0.32,0.45), vec3(0.1,0.12,0.2), gl_FragCoord.y / window_size.y); // "sky" background
  vec4 color_fg = vec4(0.0);
  float liquid_mask = 0.0;
  // terrain: ground below y=263.4 and a wall block on the right, a thin "wand" crossing the avatar
  if (world_pos.y > 263.4) color_fg = vec4(0.42,0.3,0.18,1.0);
  if (world_pos.x > 166.0 && world_pos.y > 250.0) color_fg = vec4(0.35,0.25,0.15,1.0);
  if (world_pos.y > 259.0 && world_pos.y < 263.4 && world_pos.x < 159.0) { color_fg = vec4(0.2,0.4,0.9,0.7); liquid_mask = 1.0; } // water
  if (abs(world_pos.y - 256.0) < 0.5 && world_pos.x > 154.0 && world_pos.x < 162.0) color_fg = vec4(0.9,0.2,0.9,1.0);
${composite}
  color = color_fg.rgb * color_fg.a + color * (1.0 - color_fg.a);
  gl_FragColor = vec4(color, 1.0);
}`;
    const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; };
    const prog = gl.createProgram();
    gl.attachShader(prog, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog); gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const img = new Image(); img.src = 'data:image/png;base64,' + atlas; await img.decode();
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // camera: 40x30 world px around the player (zoomed in a lot compared to Noita, to inspect detail)
    const [px, py] = params.player;
    const vw = 40, vh = 30;
    params.vroid_cam = [px - vw / 2, py - vh * 0.6, vw, vh]; // zoomed-in camera to inspect detail
    gl.uniform2f(gl.getUniformLocation(prog, 'window_size'), 640, 480);
    gl.uniform2f(gl.getUniformLocation(prog, 'world_viewport_size'), vw, vh);
    gl.uniform2f(gl.getUniformLocation(prog, 'camera_pos'), px - vw / 2, py - vh * 0.6);
    for (const [k, v] of Object.entries(params)) { const l = gl.getUniformLocation(prog, k); if (l) gl.uniform4f(l, v[0], v[1], v[2], v[3]); }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return 'ok';
  }, { header, composite, params, atlas });
  await page.screenshot({ path: out });
  console.log(result, errors.join('\n'));
  await browser.close();
})();
