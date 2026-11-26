import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { C } from '../config.ts';

// Two-step ramp: shadow, lit. Hard terminator, nearest filtering.
const ramp = new Uint8Array([105, 105, 105, 255, 255, 255, 255, 255]);
export const gradientMap = new THREE.DataTexture(ramp, 2, 1, THREE.RGBAFormat);
gradientMap.minFilter = THREE.NearestFilter;
gradientMap.magFilter = THREE.NearestFilter;
gradientMap.generateMipmaps = false;
gradientMap.needsUpdate = true;

export const rimUniform = { value: 0.16 };

// Toon material with a hard rim on lit edges. Faceting comes from non-indexed geometry.
export function toon(color: number | THREE.Color = 0xffffff, opts: THREE.MeshToonMaterialParameters = {}) {
  const m = new THREE.MeshToonMaterial({ color, gradientMap, ...opts });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = rimUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uRim;\nvoid main() {')
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        {
          vec3 vdir = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
          float rim = 1.0 - max(dot(normal, vdir), 0.0);
          float lit = max(dot(normal, normalize(vec3(-0.3, 0.8, 0.4))), 0.0);
          gl_FragColor.rgb += step(0.72, rim) * step(0.2, lit) * uRim;
        }`,
      );
  };
  return m;
}

// Screen-space constant-width inverted hull outline.
export const outlineUniforms = {
  uResolution: { value: new THREE.Vector2(375, 812) },
  uOpacity: { value: 1 },
};

const outlineVert = `
  uniform vec2 uResolution;
  uniform float uThickness;
  void main() {
    mat4 mv = modelViewMatrix;
    #ifdef USE_INSTANCING
      mv = modelViewMatrix * instanceMatrix;
    #endif
    vec4 clip = projectionMatrix * mv * vec4(position, 1.0);
    vec3 vn = normalize(mat3(mv) * normal);
    vec2 dir = (projectionMatrix * vec4(vn, 0.0)).xy;
    float len = length(dir);
    if (len > 1e-5) dir /= len;
    clip.xy += dir * uThickness * 2.0 / uResolution * clip.w;
    clip.z += 0.0004 * clip.w;
    gl_Position = clip;
  }
`;
const outlineFrag = `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() { gl_FragColor = vec4(uColor, uOpacity); }
`;

export function outlineMaterial(px = 2.5, color: number = C.ink) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uResolution: outlineUniforms.uResolution,
      uOpacity: outlineUniforms.uOpacity,
      uThickness: { value: px },
      uColor: { value: new THREE.Color(color) },
    },
    vertexShader: outlineVert,
    fragmentShader: outlineFrag,
    side: THREE.BackSide,
    transparent: false,
  });
}

// Hull geometry with smoothed normals so the extruded shell has no gaps at corners.
export function hullGeometry(g: THREE.BufferGeometry) {
  const h = new THREE.BufferGeometry();
  h.setAttribute('position', g.getAttribute('position').clone());
  if (g.index) h.setIndex(g.index.clone());
  const merged = mergeVertices(h, 1e-3);
  merged.computeVertexNormals();
  return merged;
}

export function addOutline(mesh: THREE.Mesh, px = 2.5) {
  const hull = new THREE.Mesh(hullGeometry(mesh.geometry), outlineMaterial(px));
  hull.name = 'outline';
  hull.renderOrder = -1;
  mesh.add(hull);
  return hull;
}

// Make an indexed geometry faceted (flat normals) for low-poly shading.
export function facet(g: THREE.BufferGeometry) {
  const n = g.index ? g.toNonIndexed() : g;
  n.computeVertexNormals();
  return n;
}

// Paint a geometry's vertices one color (for merged vertex-colored meshes).
export function paint(g: THREE.BufferGeometry, color: number) {
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

// Box with a different top color (seats on top, concrete on the sides).
export function box(w: number, h: number, d: number, x: number, y: number, z: number, side: number, top = side, rotY = 0) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  const cs = new THREE.Color(side), ct = new THREE.Color(top);
  const nrm = g.getAttribute('normal');
  for (let i = 0; i < n; i++) {
    const c = nrm.getY(i) > 0.5 ? ct : cs;
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

export function shape(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0) {
  let f = g.index ? g.toNonIndexed() : g;
  if (f.getAttribute('uv')) f.deleteAttribute('uv');
  f.computeVertexNormals();
  paint(f, color);
  f.translate(x, y, z);
  return f;
}
