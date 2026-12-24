// Düz renkli zeminlere (asfalt, toprak, çim, çatı) dünya konumuna göre pütür ve leke: tek küçük doku, iki okuma.
import * as THREE from 'three';
import { rng } from './format';

let tex: THREE.Texture | null = null;
function noise() {
  if (tex) return tex;
  const N = 256, r = rng(9), v = new Float32Array(N * N);
  for (const [f, amp] of [[8, 0.32], [16, 0.22], [32, 0.16], [64, 0.12], [256, 0.18]]) {
    const g = Float32Array.from({ length: f * f }, () => r()), s = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x / N * f, fy = y / N * f, x0 = Math.floor(fx), y0 = Math.floor(fy), u = s(fx - x0), w = s(fy - y0), at = (a: number, b: number) => g[(b % f) * f + (a % f)];
      v[y * N + x] += amp * ((at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - w) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * w);
    }
  }
  tex = new THREE.DataTexture(Uint8Array.from(v, a => Math.min(255, a * 255)), N, N, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  return tex;
}
export function grain<T extends THREE.Material>(m: T, strength: number): T {
  m.onBeforeCompile = sh => {
    sh.uniforms.uGrain = { value: noise() }; sh.uniforms.uGs = { value: strength };
    sh.vertexShader = 'varying vec2 vGw;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvGw = (modelMatrix * vec4(transformed, 1.)).xz;');
    sh.fragmentShader = 'varying vec2 vGw; uniform sampler2D uGrain; uniform float uGs;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat gn = texture2D(uGrain, vGw * .16).r * .5 + texture2D(uGrain, vGw * .021).r * .5; diffuseColor.rgb *= 1. + uGs * (gn - .5) * 2.;');
  };
  m.customProgramCacheKey = () => 'grain';
  return m;
}
