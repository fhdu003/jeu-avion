import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { AVIONS } from './avions.js';
import { DECOR } from './decor.js';

// ---------------------------------------------------------------- utilitaires
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const $ = id => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const params = new URLSearchParams(location.search);
const DEMO = params.has('demo'), VUE = params.get('vue'), CEL = !params.has('reel'); // cel-shading par défaut ; ?reel=1 pour l'ancien rendu
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// ---------------------------------------------------------------- types d'avions
const TYPES = {};
for (const [k, a] of Object.entries(AVIONS)) TYPES[k] = { ...a, guns: a.canons };
const PILOTABLES = Object.keys(TYPES).filter(k => TYPES[k].camp === 'a' && TYPES[k].role === 'chasseur');
const ROUNDS = [
  { env: 'archipel', titre: 'Manche 1', sous: 'Un Épervier en approche', ennemis: [{ t: 'epervier', skill: 0.5 }] },
  { env: 'archipel', titre: 'Manche 2', sous: 'Deux Autour', ennemis: [{ t: 'autour', skill: 0.55 }, { t: 'autour', skill: 0.55 }] },
  { env: 'archipel', titre: 'Convoi', sous: 'Coule le cargo et son destroyer d\'escorte', navires: ['cargo', 'destroyer'], ennemis: [{ t: 'epervier', skill: 0.6 }] },
  { env: 'archipel', titre: 'Terrain ennemi', sous: 'Détruis hangars, réservoirs et tour de contrôle', site: 'terrain', ennemis: [{ t: 'autour', skill: 0.6 }] },
  { env: 'cote', titre: 'Manche 5', sous: 'Un bombardier Marabout et son escorte', ennemis: [{ t: 'marabout', skill: 0.5 }, { t: 'epervier', skill: 0.6 }] },
  { env: 'cote', titre: 'Manche 6', sous: 'Un Harfang et une Pie-grièche', ennemis: [{ t: 'harfang', skill: 0.65 }, { t: 'piegrieche', skill: 0.6 }] },
  { env: 'cote', titre: 'Port ennemi', sous: 'Détruis les entrepôts et les réservoirs du port', site: 'port', navires: ['cargo'], ennemis: [{ t: 'vautour', skill: 0.65 }] },
  { env: 'nuages', titre: 'Manche 8', sous: 'Un Vautour et un Gerfaut au-dessus des nuages', ennemis: [{ t: 'vautour', skill: 0.7 }, { t: 'gerfaut', skill: 0.7 }] },
  { env: 'nuages', titre: 'Manche 9', sous: 'Un bombardier Condor sous escorte', ennemis: [{ t: 'condor', skill: 0.5 }, { t: 'harfang', skill: 0.7 }, { t: 'autour', skill: 0.7 }] },
  { env: 'archipel', titre: 'Escadre', sous: 'Un cuirassé et son destroyer', navires: ['cuirasse', 'destroyer'], ennemis: [{ t: 'harfang', skill: 0.7 }] },
  { env: 'archipel', titre: 'Porte-avions', sous: 'Coule le porte-avions', navires: ['porteavions', 'destroyer'], ennemis: [{ t: 'epervier', skill: 0.7 }, { t: 'epervier', skill: 0.7 }] },
  { env: 'nuages', titre: 'Duel d\'as', sous: 'Commandant Braise, sur Circaète', ennemis: [{ t: 'circaete', skill: 0.88, as: 'Commandant Braise', pv: 280 }] },
  { env: 'nuages', titre: 'Duel d\'as', sous: 'Capitaine Orage, sur Effraie', ennemis: [{ t: 'effraie', skill: 0.95, as: 'Capitaine Orage', pv: 330 }] },
];

// ---------------------------------------------------------------- rendu
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const HORIZON = new THREE.Color(0xbfd6e6), ZENITH = new THREE.Color(0x2f6fb5);
scene.fog = new THREE.Fog(HORIZON, 1500, 15000);
const camera = new THREE.PerspectiveCamera(62, 1, 1, 40000);
const hud = $('hud2d'), hctx = hud.getContext('2d');
let W = 1, H = 1, DPR = 1;
function resize() {
  W = window.innerWidth; H = window.innerHeight; DPR = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(DPR); renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  hud.width = W * DPR; hud.height = H * DPR;
}
window.addEventListener('resize', resize); window.addEventListener('orientationchange', () => setTimeout(resize, 250)); resize();

const SUN = V(0.55, 0.62, 0.56).normalize();
const hemiLight = new THREE.HemisphereLight(0xdcebff, 0x6f8fa0, 1.7); scene.add(hemiLight);
const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.6); sunLight.position.copy(SUN); scene.add(sunLight);

// rendu « cel-shading » (essai) : ombrage en aplats et contour noir
const toonGrad = (() => { const t = new THREE.DataTexture(new Uint8Array([105, 105, 105, 255, 185, 185, 185, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const outlineMat = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { w: { value: 0.07 } },
  vertexShader: 'uniform float w; void main(){ vec4 mv=modelViewMatrix*vec4(position+normal*w,1.0); gl_Position=projectionMatrix*mv; }',
  fragmentShader: 'void main(){ gl_FragColor=vec4(0.05,0.06,0.09,1.0); }' });
const outlineBig = outlineMat.clone(); outlineBig.uniforms.w.value = 0.45;
function toCel(root, olMat = outlineMat) {
  const add = [];
  root.traverse(o => { if (!o.isMesh) return; const m = o.material, verre = /verre/.test(m.name);
    o.material = new THREE.MeshToonMaterial({ map: m.map || null, color: m.color, gradientMap: toonGrad });
    if (verre) { o.material.color.set(0x9fd4ea); o.material.transparent = true; o.material.opacity = 0.5; o.material.depthWrite = false; o.renderOrder = 2; } else add.push(o); });
  for (const o of add) { // coque noire retournée, gonflée le long de normales lissées pour un trait continu
    let g = o.geometry.clone(); g.deleteAttribute('normal'); g.deleteAttribute('uv'); if (g.attributes.uv1) g.deleteAttribute('uv1');
    g = mergeVertices(g, 1e-3); g.computeVertexNormals();
    const ol = new THREE.Mesh(g, olMat); ol.frustumCulled = false; ol.userData.contour = true; o.add(ol); }
}
// ciel
const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { hor: { value: HORIZON }, zen: { value: ZENITH }, sun: { value: SUN }, cel: { value: CEL ? 1 : 0 } },
  vertexShader: 'varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `varying vec3 d; uniform vec3 hor,zen,sun; uniform float cel;
    void main(){ vec3 n=normalize(d); float h=clamp(n.y,0.0,1.0);
      float hh=pow(h,0.55); if(cel>0.5) hh=floor(hh*7.0+0.5)/7.0;
      vec3 c=mix(hor,zen,hh); if(n.y<0.0) c=mix(hor,vec3(0.16,0.33,0.45),clamp(-n.y*6.0,0.0,1.0));
      float s=max(dot(n,sun),0.0); if(cel>0.5) c=mix(c,vec3(1.0,0.96,0.82),step(0.9985,s)+0.35*step(0.995,s)*(1.0-step(0.9985,s))); else c+=vec3(1.0,0.85,0.6)*(pow(s,600.0)*3.0+pow(s,12.0)*0.22);
      gl_FragColor=vec4(c,1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}));
sky.renderOrder = -10; scene.add(sky);
{ // reflets sur les avions
  const pm = new THREE.PMREMGenerator(renderer); const s2 = new THREE.Scene(); s2.add(sky.clone());
  scene.environment = pm.fromScene(s2, 0.02, 10, 35000).texture; scene.environmentIntensity = 0.55; pm.dispose();
}

// mer
const seaMat = new THREE.ShaderMaterial({
  uniforms: { t: { value: 0 }, sun: { value: SUN }, hor: { value: HORIZON }, cam: { value: V() }, cel: { value: CEL ? 1 : 0 }, c0: { value: new THREE.Color() }, c1: { value: new THREE.Color() }, c2: { value: new THREE.Color() } },
  vertexShader: 'varying vec3 wp; void main(){ vec4 w=modelMatrix*vec4(position,1.0); wp=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
  fragmentShader: `varying vec3 wp; uniform float t,cel; uniform vec3 sun,hor,cam,c0,c1,c2;
    float w(vec2 p,vec2 d,float f,float s){ float ph=dot(p,d)*f; return sin(ph+t*s)*(1.0-smoothstep(0.35,1.4,fwidth(ph))); }
    void main(){ vec2 p=wp.xz; float dist=length(wp-cam);
      vec2 g=vec2(0.0);
      g+=vec2(0.8,0.6)*w(p,vec2(0.8,0.6),0.031,0.8)*0.5; g+=vec2(-0.53,0.85)*w(p,vec2(-0.53,0.85),0.067,1.2)*0.38;
      g+=vec2(0.21,-0.98)*w(p,vec2(0.21,-0.98),0.149,1.8)*0.3; g+=vec2(0.93,-0.37)*w(p,vec2(0.93,-0.37),0.317,2.5)*0.24; g+=vec2(-0.71,-0.7)*w(p,vec2(-0.71,-0.7),0.71,3.4)*0.18;
      vec3 n=normalize(vec3(-g.x*0.35,1.0,-g.y*0.35));
      vec3 v=normalize(cam-wp); float fr=pow(1.0-max(dot(n,v),0.0),4.0);
      vec3 deep=vec3(0.015,0.09,0.19), shal=vec3(0.03,0.19,0.30);
      vec3 c=mix(deep,shal,clamp(0.5+0.45*(g.x+g.y),0.0,1.0)); c=mix(c,hor*0.9,fr*0.75);
      vec3 r=reflect(-v,n); float s=max(dot(r,sun),0.0); c+=vec3(1.0,0.9,0.7)*(pow(s,180.0)*0.6+pow(s,20.0)*0.08);
      if(cel>0.5){ // mer en aplats : grandes nappes de couleur et petites crêtes d'écume près de l'avion
        vec2 a=p*0.012; float q=sin(a.x+t*0.25)*sin(a.y*1.3-t*0.2)+0.6*sin(a.x*2.3-a.y*1.7+t*0.4)*sin(a.x*1.1+a.y*2.6-t*0.3);
        q*=1.0-smoothstep(1500.0,5500.0,dist);
        c=c0; c=mix(c,c1,step(0.25,q)); c=mix(c,c2,step(0.3,-q));
        vec2 b2=p*0.05; float w2=sin(b2.x+t*0.8)*sin(b2.y*1.2+t*0.6)*sin((b2.x+b2.y)*0.7-t*0.5);
        c=mix(c,vec3(0.93,0.97,1.0),step(0.8,w2)*(1.0-smoothstep(300.0,1800.0,dist))); }
      float f=smoothstep(1500.0,15000.0,dist); c=mix(c,hor,f);
      gl_FragColor=vec4(c,1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const sea = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), seaMat); sea.rotation.x = -Math.PI / 2; scene.add(sea);

// ---------------------------------------------------------------- décors
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ENVS = {
  archipel: { nom: 'Archipel', hor: 0xbfd6e6, zen: 0x2f6fb5, sun: [0.55, 0.62, 0.56], fog: [1500, 15000], hemi: [0xdcebff, 0x6f8fa0, 1.7], sunCol: 0xfff1d6, sunI: 2.6, sea: [[0.05, 0.27, 0.50], [0.09, 0.37, 0.61], [0.03, 0.20, 0.42]], cloud: 0xffffff, nClouds: 40, cloudAlt: [560, 1750] },
  cote: { nom: 'Côte', hor: 0xd9e6e2, zen: 0x4f8cc4, sun: [-0.5, 0.6, 0.55], fog: [1500, 15000], hemi: [0xe6efff, 0x7f9a8a, 1.7], sunCol: 0xfff4dc, sunI: 2.6, sea: [[0.06, 0.30, 0.44], [0.10, 0.40, 0.54], [0.04, 0.23, 0.37]], cloud: 0xffffff, nClouds: 30, cloudAlt: [750, 1900] },
  nuages: { nom: 'Mer de nuages', hor: 0xffc08c, zen: 0x43467f, sun: [0.78, 0.17, -0.6], fog: [1200, 13000], hemi: [0xffdcc0, 0x6a5878, 1.55], sunCol: 0xffb478, sunI: 2.5, sea: [[0.05, 0.06, 0.16], [0.07, 0.08, 0.2], [0.03, 0.04, 0.12]], cloud: 0xffe9d8, nClouds: 26, cloudAlt: [950, 2000], floor: 340 },
};
let envName = '', islands = [], landFn = null; const envGroup = new THREE.Group(); scene.add(envGroup); const dmodels = {};
const cloudGrad = (() => { const t = new THREE.DataTexture(new Uint8Array([198, 205, 225, 255, 255, 255, 255, 255]), 2, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
function islandH(is, x, z) {
  const dx = x - is.x, dz = z - is.z, r = Math.hypot(dx, dz) / is.R; if (r >= 1.1) return -5;
  const a = Math.atan2(dz, dx);
  const wob = 1 + 0.18 * Math.sin(a * 3 + is.p) + 0.1 * Math.sin(a * 5 + is.p * 2.3) + 0.06 * Math.sin(a * 9 + is.p * 4.1);
  const rr = r / wob; if (rr >= 1) return -5;
  const e = 1 - rr, beach = clamp(e / 0.08, 0, 1) * 5;
  const k = clamp((e - 0.07) / 0.93, 0, 1), dome = k * k * (3 - 2 * k);
  const mont = is.pal === 'mont';
  const rough = mont ? 0.62 + 0.2 * Math.sin(x * 0.011 + is.p) * Math.cos(z * 0.013 - is.p) + 0.18 * Math.sin(x * 0.027 - z * 0.021 + is.p * 3) : 0.8 + 0.14 * Math.sin(x * 0.006 + is.p) * Math.cos(z * 0.007 - is.p) + 0.06 * Math.sin(x * 0.013 - z * 0.011 + is.p * 3);
  let hill = Math.pow(dome, mont ? 1.25 : 0.9) * is.H * clamp(rough, 0.25, 1) * (mont ? 1 + 0.5 * Math.pow(k, 4) : 1);
  if (is.flat) hill = Math.min(is.flat, hill * 3); // plateau, pour le terrain d'aviation
  else { const L = is.L || 4, t = hill / is.H * L, f = t - Math.floor(t); hill = (Math.floor(t) + (mont ? sst(0.7, 1, f) : 0.12 * f + 0.88 * sst(0.82, 1, f))) * is.H / L; } // terrasses et falaises
  return -1 + beach + hill;
}
function coteH(x, z) { // grande côte au nord : plage, falaises, puis collines et champs
  const zc = -1700 + 260 * Math.sin(x * 0.0011) + 140 * Math.sin(x * 0.0031 + 1), d = zc - z; if (d <= 0) return -5;
  const beach = clamp(d / 40, 0, 1) * 5, cl = 0.5 + 0.5 * Math.sin(x * 0.0019 + 0.7);
  const cliff = sst(40, 70 + 90 * (1 - cl), d) * (18 + 50 * cl);
  const hills = sst(150, 2500, d) * (40 + 70 * (0.5 + 0.5 * Math.sin(x * 0.0021 + z * 0.0017)) + 50 * (0.5 + 0.5 * Math.sin(x * 0.0007 - z * 0.0011 + 2)));
  return -1 + beach + cliff + hills;
}
function terrainH(x, z) { let h = 0; for (const is of islands) { if (Math.abs(x - is.x) < is.R * 1.3 && Math.abs(z - is.z) < is.R * 1.3) h = Math.max(h, islandH(is, x, z)); } if (landFn) h = Math.max(h, landFn(x, z)); return h; }
const slopeAt = (x, z) => Math.hypot(terrainH(x + 6, z) - terrainH(x - 6, z), terrainH(x, z + 6) - terrainH(x, z - 6)) / 12;
const PAL = { ile: { sand: 0xe6d8a6, g: [0x8cc45c, 0x66a64e, 0x7db557], rock: 0xa39a8b, cliff: 0xbdb096, top: 0xa39a8b }, mont: { sand: 0x6f6b7a, g: [0x77728a, 0x6a667c, 0x807b90], rock: 0x8c879c, cliff: 0x575366, top: 0xf4f3f8 } };
const CHAMPS = [0x8fc45e, 0x6fa84c, 0xdccb6a, 0xb08348, 0x5f9c52, 0xa6cf72, 0xc9b85c];
// maillage à facettes : chaque triangle prend une couleur franche selon sa hauteur et sa pente
function faceMesh(pts, cols, rows, colorFn) {
  const pos = [], col = [], c = new THREE.Color(), a = V(), b = V(), n = V();
  const tri = (i, j, k) => { let p = pts[i], q = pts[j], r = pts[k]; a.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]); b.set(r[0] - p[0], r[1] - p[1], r[2] - p[2]); n.crossVectors(a, b).normalize();
    if (n.y < 0) { const t = q; q = r; r = t; } // un relief se regarde toujours du dessus
    c.set(colorFn((p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3, (p[2] + q[2] + r[2]) / 3, Math.abs(n.y))); pos.push(...p, ...q, ...r); for (let t = 0; t < 3; t++) col.push(c.r, c.g, c.b); };
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols; j++) { const j2 = (j + 1) % cols; if (j2 === 0 && !pts.wrap) continue; const A = i * cols + j, B = i * cols + j2, C = A + cols, D = B + cols; if (pts.flip) { tri(A, B, C); tri(B, D, C); } else { tri(A, C, B); tri(B, C, D); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGrad })); envGroup.add(m); return m;
}
function buildIsland(is) {
  islands.push(is); const rings = 52, segs = 96, pts = [], pal = PAL[is.pal || 'ile']; pts.wrap = true;
  for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) { const r = Math.pow(i / (rings - 1), 0.85) * is.R * 1.22, a = (j / segs) * 2 * Math.PI, px = is.x + Math.cos(a) * r, pz = is.z + Math.sin(a) * r; pts.push([px, islandH(is, px, pz), pz]); }
  const L = is.L || 4;
  faceMesh(pts, segs, rings, (x, h, z, ny) => {
    if (h < 4.2) return pal.sand; if (ny < (is.pal === 'mont' ? 0.72 : 0.8)) return pal.cliff; if (is.flat) return pal.g[0];
    const lv = Math.floor(h / (is.H / L) + 0.15); return lv >= L - 1 ? pal.top : pal.g[lv % pal.g.length];
  });
}
function buildCoast() {
  landFn = coteH; const cols = 150, rows = 58, pts = []; pts.flip = true;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const x = -11000 + 22000 * j / (cols - 1), d = -70 + 7000 * Math.pow(i / (rows - 1), 1.7), zc = -1700 + 260 * Math.sin(x * 0.0011) + 140 * Math.sin(x * 0.0031 + 1), z = zc - d; pts.push([x, coteH(x, z), z]); }
  faceMesh(pts, cols, rows, (x, h, z, ny) => {
    if (h < 4.2) return 0xe6d8a6; if (ny < 0.75) return 0xc2b59a;
    const cx = Math.floor(x / 260), cz = Math.floor(z / 320), hsh = Math.abs(Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % 1;
    return h > 175 ? 0x4f8f4a : CHAMPS[Math.floor(hsh * CHAMPS.length)];
  });
}
// objets de décor posés en nombre (maisons, entrepôts) : une seule géométrie, beaucoup d'exemplaires
function placeModel(key, mats) {
  const src = dmodels[key]; if (!src || !mats.length) return; src.updateMatrixWorld(true);
  src.traverse(o => { if (!o.isMesh || o.userData.contour) return; const im = new THREE.InstancedMesh(o.geometry, o.material, mats.length); im.userData.shared = true; const m4 = new THREE.Matrix4();
    mats.forEach((m, i) => im.setMatrixAt(i, m4.multiplyMatrices(m, o.matrixWorld))); im.frustumCulled = false; envGroup.add(im); });
}
const _pm = new THREE.Matrix4(), _pq = new THREE.Quaternion(), _pe = new THREE.Euler();
const matAt = (x, y, z, ry, s = 1) => new THREE.Matrix4().compose(V(x, y, z), _pq.setFromEuler(_pe.set(0, ry, 0)), V(s, s, s));
function village(cx, cz, n, rad, r) { const mats = []; let tries = 0; const y0 = terrainH(cx, cz);
  while (mats.length < n && tries++ < n * 30) { const a = r() * 6.283, d = Math.sqrt(r()) * rad, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, h = terrainH(x, z); if (h < 5 || Math.abs(h - y0) > 14 || slopeAt(x, z) > 0.25) continue; mats.push(matAt(x, h - 0.3, z, Math.floor(r() * 8) * 0.785, 1.6 + r() * 0.8)); }
  placeModel('maison', mats); }
function trees(r, sample, n, big = 1) { // arbres ronds en plaine, sapins en hauteur
  const round = [], pine = [], cr = [], cp = [], c = new THREE.Color(), greens = [0x3f8f45, 0x4fa04a, 0x358040, 0x5aab50];
  for (let i = 0; i < n; i++) { const p = sample(r); if (!p) continue; const [x, z, hi] = p, h = terrainH(x, z); if (h < 6 || slopeAt(x, z) > 0.45) continue; const s = (9 + r() * 7) * big;
    if (hi) { pine.push(new THREE.Matrix4().compose(V(x, h + s * 1.25, z), _pq.identity(), V(s * 0.62, s * 1.25, s * 0.62))); cp.push(c.set(r() < 0.5 ? 0x2f6f45 : 0x2a6040).clone()); }
    else { round.push(new THREE.Matrix4().compose(V(x, h + s * 0.75, z), _pq.identity(), V(s, s * 1.05, s))); cr.push(c.set(greens[Math.floor(r() * 4)]).clone()); } }
  const mk = (geo, mats, cols) => { if (!mats.length) return; const im = new THREE.InstancedMesh(geo, new THREE.MeshToonMaterial({ gradientMap: toonGrad }), mats.length); mats.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, cols[i]); }); im.frustumCulled = false; envGroup.add(im); };
  mk(new THREE.IcosahedronGeometry(1, 1), round, cr); mk(new THREE.ConeGeometry(1, 2, 6), pine, cp);
}
function clouds(e, r) { // nuages en volume : grappes de boules à fond plat
  const mats = [], q = new THREE.Quaternion();
  for (let i = 0; i < e.nClouds; i++) { const cx = (r() - 0.5) * 17000, cz = (r() - 0.5) * 17000, cy = e.cloudAlt[0] + r() * (e.cloudAlt[1] - e.cloudAlt[0]), n = 5 + Math.floor(r() * 5), s = 110 + r() * 130;
    for (let k = 0; k < n; k++) { const rr = s * (0.6 + r() * 0.7), ox = (r() - 0.5) * s * 3.2, oz = (r() - 0.5) * s * 1.8; mats.push(new THREE.Matrix4().compose(V(cx + ox, cy + rr * 0.45 - Math.abs(ox) * 0.08, cz + oz), q, V(rr, rr * 0.62, rr))); } }
  if (e.floor) for (let i = 0; i < 150; i++) { const a = r() * 6.283, d = 600 + Math.sqrt(r()) * 9000, rr = 260 + r() * 340; mats.push(new THREE.Matrix4().compose(V(Math.cos(a) * d, e.floor + rr * 0.1, Math.sin(a) * d), q, V(rr, rr * 0.42, rr))); }
  const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshToonMaterial({ color: e.cloud, gradientMap: cloudGrad }), mats.length); mats.forEach((m, i) => im.setMatrixAt(i, m)); im.frustumCulled = false; envGroup.add(im);
  if (e.floor) { const fl = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), new THREE.MeshBasicMaterial({ color: 0xf3cdb4, side: THREE.DoubleSide, fog: true })); fl.rotation.x = -Math.PI / 2; fl.position.y = e.floor; envGroup.add(fl); }
}
function box(x, y, z, sx, sy, sz, color, ry = 0) { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshToonMaterial({ color, gradientMap: toonGrad })); m.position.set(x, y, z); m.rotation.y = ry; envGroup.add(m); return m; }
let siteDefs = []; // cibles au sol de l'ambiance : [site, modèle, x, z, cap, objectif]
function setEnv(name) {
  if (envName === name) return; envName = name; const e = ENVS[name], r = rng(name.length * 977 + 5);
  for (const c of [...cibles]) c.remove(true);
  envGroup.traverse(o => { if (o.isMesh && !o.userData.shared) { o.geometry.dispose(); if (o.material.dispose) o.material.dispose(); } else if (o.isInstancedMesh) o.dispose(); }); envGroup.clear();
  islands = []; landFn = null; siteDefs = [];
  HORIZON.set(e.hor); ZENITH.set(e.zen); SUN.set(...e.sun).normalize(); scene.fog.color.copy(HORIZON); scene.fog.near = e.fog[0]; scene.fog.far = e.fog[1];
  hemiLight.color.set(e.hemi[0]); hemiLight.groundColor.set(e.hemi[1]); hemiLight.intensity = e.hemi[2]; sunLight.color.set(e.sunCol); sunLight.intensity = e.sunI; sunLight.position.copy(SUN);
  seaMat.uniforms.c0.value.setRGB(...e.sea[0]); seaMat.uniforms.c1.value.setRGB(...e.sea[1]); seaMat.uniforms.c2.value.setRGB(...e.sea[2]);
  const onIsland = (is, lo, hi) => rr => { const a = rr() * 6.283, d = Math.sqrt(rr()) * is.R, x = is.x + Math.cos(a) * d, z = is.z + Math.sin(a) * d, h = islandH(is, x, z); return h > lo && h < hi ? [x, z, h > is.H * 0.45] : null; };
  if (name === 'archipel') {
    const L = [[900, -2600, 900, 330, 1.2], [-2300, -900, 650, 210, 3.4], [2600, 1300, 1100, 420, 5.1], [-1400, 2800, 520, 150, 0.4], [-3900, -3300, 780, 260, 2.2], [3800, -3400, 450, 120, 4.4]];
    for (const [x, z, R, H, p] of L) { const is = { x, z, R, H, p }; buildIsland(is); trees(r, onIsland(is, 7, H * 0.8), Math.round(R * 0.55)); }
    const base = { x: 4400, z: 3900, R: 820, H: 60, p: 2.6, flat: 20 }; buildIsland(base); trees(r, rr => { const p = onIsland(base, 7, 99)(rr); return p && Math.hypot(p[0] - base.x, p[1] - base.z) > 400 ? p : null; }, 160);
    // terrain d'aviation sur l'île plate
    const ca = Math.cos(0.5), sa = Math.sin(0.5), P = (u, v) => [base.x + ca * u - sa * v, base.z + sa * u + ca * v], yb = 24.6;
    box(base.x, yb - 0.2, base.z, 640, 1, 36, 0x4d5157, -0.5); for (let u = -280; u <= 280; u += 56) { const [x, z] = P(u, 0); box(x, yb + 0.35, z, 26, 0.2, 1.6, 0xf0efe8, -0.5); }
    { const [x, z] = P(0, 62); box(x, yb - 0.25, z, 300, 0.9, 70, 0x8b8e8c, -0.5); }
    for (const u of [-90, 0, 90]) { const [x, z] = P(u, 88); siteDefs.push(['terrain', 'hangar', x, z, -0.5 + Math.PI, true]); }
    { const [x, z] = P(190, 70); siteDefs.push(['terrain', 'tour', x, z, -0.5, true]); }
    for (const [u, v] of [[-210, 80], [-232, 98], [-188, 100]]) { const [x, z] = P(u, v); siteDefs.push(['terrain', 'reservoir', x, z, 0, true]); }
    for (const [u, v] of [[-330, -50], [330, -50], [-300, 130], [300, 130]]) { const [x, z] = P(u, v); siteDefs.push(['terrain', 'dca', x, z, 0, false]); }
    // village, port et phare sur la première île
    const I = L[0], vx = I[0] + 430, vz = I[1] + 380; village(vx, vz, 30, 170, r);
    let best = null; for (let a = 0; a < 6.283; a += 0.05) { const x = I[0] + Math.cos(a) * I[2] * 0.93, z = I[1] + Math.sin(a) * I[2] * 0.93, h = terrainH(x, z); if (h > 3 && h < 12 && (!best || Math.hypot(x - vx, z - vz) < best.d)) best = { x, z, h, a, d: Math.hypot(x - vx, z - vz) }; }
    if (best) { const ox = Math.cos(best.a), oz = Math.sin(best.a); box(best.x + ox * 95, 1.2, best.z + oz * 95, 14, 3, 190, 0x9c8f7a, Math.atan2(ox, oz)); placeModel('entrepot', [matAt(best.x - ox * 18 - oz * 30, best.h, best.z - oz * 18 + ox * 30, Math.atan2(ox, oz) + 1.57, 1.3), matAt(best.x - ox * 18 + oz * 34, best.h, best.z - oz * 18 - ox * 34, Math.atan2(ox, oz) + 1.57, 1.3)]); }
    let cap = null; for (let a = 0; a < 6.283; a += 0.05) { const x = I[0] + Math.cos(a) * I[2] * 0.8, z = I[1] + Math.sin(a) * I[2] * 0.8, h = terrainH(x, z); if (slopeAt(x, z) < 0.15 && h > 40 && (!cap || h > cap.h) && Math.hypot(x - vx, z - vz) > 500) cap = { x, z, h }; }
    if (cap) placeModel('phare', [matAt(cap.x, cap.h, cap.z, 0, 2.2)]);
  } else if (name === 'cote') {
    buildCoast(); for (const [x, z, R, H, p] of [[1900, 700, 380, 120, 2.1], [-2700, 1000, 300, 90, 4]]) { const is = { x, z, R, H, p }; buildIsland(is); trees(r, onIsland(is, 7, H * 0.8), 90); }
    trees(r, rr => { const x = (rr() - 0.5) * 16000, z = -1900 - rr() * 5500, cx = Math.floor(x / 520), cz = Math.floor(z / 640); return (Math.abs(Math.sin(cx * 7.13 + cz * 3.71) * 9973) % 1) > 0.62 ? [x, z, terrainH(x, z) > 150] : null; }, 2600, 1.15);
    village(-2300, -2650, 44, 230, r); village(2700, -2900, 36, 200, r); village(300, -3900, 30, 190, r);
    // port de la côte basse : quai, entrepôts (objectifs) et batteries
    const px = -1195, zc = -1700 + 260 * Math.sin(px * 0.0011) + 140 * Math.sin(px * 0.0031 + 1);
    box(px, 1.4, zc + 110, 16, 3.4, 260, 0x9c8f7a); box(px - 150, 1.4, zc + 70, 12, 3.4, 170, 0x9c8f7a);
    for (const dx of [-120, -40, 60]) siteDefs.push(['port', 'entrepot', px + dx, zc - 62, 1.57, true]);
    siteDefs.push(['port', 'reservoir', px + 170, zc - 80, 0, true], ['port', 'reservoir', px + 200, zc - 100, 0, true]);
    for (const [dx, dz] of [[-230, -70], [290, -75], [30, -150]]) siteDefs.push(['port', 'dca', px + dx, zc + dz, 0, false]);
    const lx = 470, lz = -1700 + 260 * Math.sin(lx * 0.0011) + 140 * Math.sin(lx * 0.0031 + 1) - 150; placeModel('phare', [matAt(lx, terrainH(lx, lz), lz, 0, 2.2)]);
  } else {
    for (const [x, z, R, H, p, L] of [[1500, -3200, 1900, 1250, 1.2, 7], [-3400, -600, 1600, 980, 3.4, 6], [3600, 2200, 1700, 1100, 5.1, 6], [-1800, 3800, 1400, 820, 0.4, 5], [-5200, -4200, 1500, 900, 2.2, 5]]) buildIsland({ x, z, R, H, p, L, pal: 'mont' });
  }
  clouds(e, r);
  for (const [site, k, x, z, ry, obj] of siteDefs) new Cible(k, x, z, ry, { site, active: false, objectif: obj });
}

// ---------------------------------------------------------------- particules
const puffTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d'); const g = c.createRadialGradient(32, 32, 2, 32, 32, 30); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv); })();
const parts = [];
for (let i = 0; i < 180; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false })); s.visible = false; scene.add(s); parts.push({ s, life: 0, max: 1, vel: V(), grow: 0, a: 1 }); }
let partI = 0;
function puff(pos, color, size, life, vel, grow = 0, alpha = 0.8, add = false) {
  const p = parts[partI = (partI + 1) % parts.length]; p.s.position.copy(pos); p.s.material.color.set(color); p.s.material.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending;
  p.s.scale.setScalar(size); p.life = p.max = life; p.vel.copy(vel || V()); p.grow = grow; p.a = alpha; p.s.visible = true;
}
function explode(pos, k = 1) {
  for (let i = 0; i < 14; i++) puff(pos.clone().add(V((Math.random() - .5) * 8, (Math.random() - .5) * 8, (Math.random() - .5) * 8)), i % 2 ? 0xffb040 : 0xfff2b0, 10 + Math.random() * 14, 0.5 + Math.random() * 0.5, V((Math.random() - .5) * 40, (Math.random() - .5) * 40, (Math.random() - .5) * 40), 40, 1, true);
  for (let i = 0; i < 10; i++) puff(pos.clone(), 0x2a2622, 14, 1.8 + Math.random(), V((Math.random() - .5) * 22, Math.random() * 14, (Math.random() - .5) * 22), 26, 0.75);
}

// ---------------------------------------------------------------- balles
const NB = 320, bullets = [];
const bulletMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.4, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), NB);
bulletMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); bulletMesh.frustumCulled = false; scene.add(bulletMesh);
for (let i = 0; i < NB; i++) { bullets.push({ on: false, pos: V(), vel: V(), life: 0, team: 0, dmg: 0 }); bulletMesh.setColorAt(i, new THREE.Color(1, 1, 1)); }
let bulI = 0; const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s1 = V(1, 1, 1), _s0 = V(0, 0, 0), _z = V(0, 0, 1), _c = new THREE.Color();
function shootFrom(pl, origin, dir, spread) { // tir de tourelle : part d'un point, dans une direction
  const b = bullets[bulI = (bulI + 1) % NB]; b.pos.copy(origin);
  b.vel.copy(dir).add(V((Math.random() - .5) * spread, (Math.random() - .5) * spread, (Math.random() - .5) * spread)).normalize().multiplyScalar(600);
  b.life = 1.0; b.team = pl.team; b.dmg = pl.type.dmg; b.on = true;
  bulletMesh.setColorAt(bulI, _c.set(pl.team === 0 ? 0xffe08a : 0xff7a5a)); bulletMesh.instanceColor.needsUpdate = true;
}
function shoot(pl, gun) {
  const b = bullets[bulI = (bulI + 1) % NB];
  b.pos.set(gun[0], gun[1], gun[2]).applyQuaternion(pl.quat).add(pl.pos);
  const spread = pl.isPlayer ? 0.004 : 0.02;
  b.vel.copy(pl.fwd).add(V((Math.random() - .5) * spread, (Math.random() - .5) * spread, (Math.random() - .5) * spread)).normalize().multiplyScalar(620).addScaledVector(pl.fwd, pl.speed);
  b.life = 1.15; b.team = pl.team; b.dmg = pl.type.dmg; b.on = true;
  bulletMesh.setColorAt(bulI, _c.set(pl.team === 0 ? 0xffe08a : 0xff7a5a));
  bulletMesh.instanceColor.needsUpdate = true;
}

// ---------------------------------------------------------------- son
let actx = null, engGain = null, engOsc = null, engFilt = null, muted = false;
function audioInit() {
  if (actx || muted) return;
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    engOsc = actx.createOscillator(); engOsc.type = 'sawtooth'; engOsc.frequency.value = 70;
    const o2 = actx.createOscillator(); o2.type = 'square'; o2.frequency.value = 35;
    engFilt = actx.createBiquadFilter(); engFilt.type = 'lowpass'; engFilt.frequency.value = 380;
    engGain = actx.createGain(); engGain.gain.value = 0.0;
    engOsc.connect(engFilt); o2.connect(engFilt); engFilt.connect(engGain); engGain.connect(actx.destination); engOsc.start(); o2.start(); engOsc._o2 = o2;
  } catch (e) { actx = null; }
}
function noise(dur, freq, vol, type = 'bandpass') {
  if (!actx || muted) return;
  const n = Math.floor(actx.sampleRate * dur), buf = actx.createBuffer(1, n, actx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
  const s = actx.createBufferSource(); s.buffer = buf; const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = freq; const g = actx.createGain(); g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(actx.destination); s.start();
}
function beep(f, dur, vol) { if (!actx || muted) return; const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f; o.type = 'triangle'; g.gain.setValueAtTime(vol, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + dur); o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + dur); }

// ---------------------------------------------------------------- avions
const models = {};
const planes = [];
let player = null;
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _qa = new THREE.Quaternion(), _AX = V(1, 0, 0), _AY = V(0, 1, 0), _AZ = V(0, 0, 1);
class Plane {
  constructor(typeKey, team) {
    this.type = TYPES[typeKey]; this.key = typeKey; this.team = team; this.isPlayer = false;
    this.pos = V(); this.yaw = 0; this.pitch = 0; this.bank = 0; this.speed = this.type.cruise;
    this.quat = new THREE.Quaternion(); this.fwd = V(0, 0, -1); this.vel = V();
    this.hp = this.type.hp; this.alive = true; this.dying = 0;
    this.in = { roll: 0, pitch: 0, yaw: 0, boost: false, brake: false, fire: false };
    this.fireCd = 0; this.gunI = 0; this.stun = 0; this.smokeT = 0; this.boostE = 1; this.invul = 0;
    this.ai = { mode: 'attack', t: 0, side: 1, skill: 0.6, cd: 4, press: 0, man: 'break', v: 0, ft: 0 }; this.as = null;
    this.mesh = models[typeKey].clone(true); this.props = [];
    this.mesh.traverse(o => { if (o.name && /helice/i.test(o.name) && !(o.parent && /helice/i.test(o.parent.name))) this.props.push(o); });
    for (const p of this.props) { const d = new THREE.Mesh(new THREE.CircleGeometry(this.type.rb || 1.55, 20), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false })); p.add(d); p.userData.spin = /_B$/.test(p.name) ? -1 : 1; }
    scene.add(this.mesh);
  }
  orient() {
    _e.set(this.pitch, this.yaw, -this.bank, 'YXZ'); this.quat.setFromEuler(_e);
    this.fwd.set(0, 0, -1).applyQuaternion(this.quat); this.mesh.quaternion.copy(this.quat); this.mesh.position.copy(this.pos);
  }
  // vol « réel » du joueur : le roulis incline l'avion, on vire en tirant sur le manche
  flyReal(dt) {
    const ty = this.type, inp = this.in, q = this.quat;
    if (this.cool > 0) this.cool -= dt;
    if (this.auto) { // demi-tour automatique : ailes à plat, demi-boucle vers le haut, demi-tonneau
      const a = this.auto; this.pr = 0; this.rr = 0;
      if (a.ph === 0) { const d = clamp(-this.bank * 7, -4.5, 4.5); _qa.setFromAxisAngle(_AZ, -d * dt); q.multiply(_qa); a.t += dt; if (Math.abs(this.bank) < 0.06 || a.t > 1.2) a.ph = 1; }
      else if (a.ph === 1) { const st = Math.min(1.75 * dt, Math.PI - a.acc); _qa.setFromAxisAngle(_AX, st); q.multiply(_qa); a.acc += st; if (a.acc >= Math.PI - 1e-4) { a.ph = 2; a.acc = 0; } }
      else { const st = Math.min(4.4 * dt, Math.PI - a.acc); _qa.setFromAxisAngle(_AZ, -st * a.dir); q.multiply(_qa); a.acc += st; if (a.acc >= Math.PI - 1e-4) { this.auto = null; this.cool = 4; q.normalize(); if (this.isPlayer) camQ.copy(q); } }
      q.normalize(); this.syncFromQuat(); return;
    }
    // roulis : on commande la vitesse de roulis, l'avion garde son inclinaison quand on revient au neutre
    const horiz = Math.cos(this.pitch);
    this.rr = lerp(this.rr || 0, inp.roll * 3.3 * (0.7 + 0.3 * ty.turn), Math.min(1, dt * 9));
    _qa.setFromAxisAngle(_AZ, -this.rr * dt); q.multiply(_qa);
    // tangage autour de l'axe des ailes
    const auth = clamp((this.speed - 40) / (ty.cruise - 40), 0.25, 1.1) * (inp.brake ? 1.3 : 1);
    this.pr = inp.pitch * (inp.pitch > 0 ? 1.25 : 0.75) * ty.turn * auth;
    _qa.setFromAxisAngle(_AX, this.pr * dt); q.multiply(_qa);
    // palonnier : lacet à plat, pour corriger la visée sans incliner l'avion
    if (inp.yaw) { this.yr = lerp(this.yr || 0, inp.yaw * 0.42 * auth, Math.min(1, dt * 8)); _qa.setFromAxisAngle(_AY, -this.yr * dt); q.multiply(_qa); } else this.yr = 0;
    // ce que fait la gravité : incliné sans tirer, l'avion glisse doucement du côté penché et le nez s'alourdit
    const v = Math.max(this.speed, 70), sb = Math.sin(this.bank), cb = Math.cos(this.bank);
    _qa.setFromAxisAngle(_AY, -9.81 * sb / v * 1.15 * Math.max(horiz, 0) * dt); q.premultiply(_qa);
    let drop = 9.81 * (1 - Math.max(cb, 0)) / v * 0.8;
    if (this.speed < 62) drop += (62 - this.speed) * 0.03;
    if (this.pos.y > 2800) drop += 0.3;
    if (drop > 0 && this.fwd.y > -0.97) { _d.crossVectors(this.fwd, _AY).normalize(); _qa.setFromAxisAngle(_d, -drop * dt); q.premultiply(_qa); }
    q.normalize(); this.syncFromQuat();
  }
  syncFromQuat() {
    _e.setFromQuaternion(this.quat, 'YXZ'); this.pitch = _e.x; this.yaw = _e.y; this.bank = -_e.z;
    this.fwd.set(0, 0, -1).applyQuaternion(this.quat); this.mesh.quaternion.copy(this.quat); this.mesh.position.copy(this.pos);
  }
  update(dt) {
    const ty = this.type, inp = this.in;
    for (const p of this.props) p.rotation.z += dt * 38 * (p.userData.spin || 1);
    if (this.dying > 0) { // chute
      this.dying -= dt; this.pitch = lerp(this.pitch, -1.1, dt * 0.8); this.bank += dt * 2.4; this.speed = lerp(this.speed, 90, dt);
      this.orient(); this.pos.addScaledVector(this.fwd, this.speed * dt); this.pos.y -= dt * 25;
      if (Math.random() < 0.7) puff(this.pos, 0x1c1a18, 12, 1.6, V(0, 6, 0), 18, 0.8);
      if (Math.random() < 0.4) puff(this.pos, 0xff9a30, 7, 0.3, V(), 10, 1, true);
      if (this.pos.y < terrainH(this.pos.x, this.pos.z) + 2 || this.dying <= 0) { explode(this.pos); noise(0.9, 180, 0.5, 'lowpass'); this.remove(); }
      return;
    }
    if (this.stun > 0) { this.stun -= dt; horiz(this); steer(this, _D.copy(_fh)); inp.fire = false; inp.boost = false; inp.brake = false; } // sonné : vol droit, ailes à plat
    if (this.invul > 0) this.invul -= dt;
    this.flyReal(dt);
    // vitesse
    let vt = ty.cruise;
    if (inp.boost && this.boostE > 0.02) { vt = ty.vmax * 1.22; this.boostE = Math.max(0, this.boostE - dt / 5); } else this.boostE = Math.min(1, this.boostE + dt / 11);
    if (inp.brake) vt = ty.cruise * 0.58;
    this.speed += (vt - this.speed) * dt * (inp.brake ? 0.9 : 0.55);
    this.speed -= 9.81 * Math.sin(this.pitch) * dt * 1.5;
    this.speed -= Math.abs(Math.sin(this.bank)) * dt * 3.5;
    this.speed -= Math.abs(this.pr || 0) * 7.5 * dt;
    if (this.auto) this.speed = Math.max(this.speed, 82); // tirer sur le manche coûte de la vitesse
    this.speed = clamp(this.speed, 45, ty.vmax * 1.5);
    this.vel.copy(this.fwd).multiplyScalar(this.speed);
    this.pos.addScaledVector(this.vel, dt); this.mesh.position.copy(this.pos);
    // tir
    this.fireCd -= dt;
    if (inp.fire && this.fireCd <= 0 && this.stun <= 0 && !this.auto) {
      this.fireCd = ty.rof; const g = ty.guns[this.gunI = (this.gunI + 1) % ty.guns.length]; shoot(this, g);
      if (this.isPlayer) noise(0.05, 900, 0.16); else if (player && this.pos.distanceTo(player.pos) < 500) noise(0.05, 500, 0.05);
    }
    // fumée si touché
    if (this.hp < ty.hp * 0.45) { this.smokeT -= dt; if (this.smokeT <= 0) { this.smokeT = 0.06; puff(_d.copy(this.pos).addScaledVector(this.fwd, -9), this.hp < ty.hp * 0.2 ? 0x1c1a18 : 0x9a9a9a, this.isPlayer ? 2.5 : 6, this.isPlayer ? 0.7 : 1.3, V(0, 3, 0), this.isPlayer ? 6 : 14, this.isPlayer ? 0.3 : 0.55); } }
    // sol
    if (this.pos.y < terrainH(this.pos.x, this.pos.z) + 3) { this.hp = 0; explode(this.pos); noise(0.9, 180, 0.5, 'lowpass'); if (this.isPlayer) this.deathCause = 'sol'; this.remove(); }
  }
  hit(dmg, by) {
    if (!this.alive || this.dying > 0 || this.invul > 0) return;
    this.hp -= dmg; puff(this.pos.clone().add(V((Math.random() - .5) * 4, (Math.random() - .5) * 2, (Math.random() - .5) * 4)), 0xffe2a0, 4, 0.18, V(), 20, 1, true);
    if (this.isPlayer) { shake = Math.min(1, shake + 0.35); noise(0.08, 240, 0.25, 'lowpass'); }
    if (this.hp <= 0) { this.hp = 0; this.dying = 3.2; explode(this.pos); noise(0.6, 260, 0.45, 'lowpass'); if (!this.isPlayer) kills++; }
  }
  remove() { this.alive = false; scene.remove(this.mesh); const i = planes.indexOf(this); if (i >= 0) planes.splice(i, 1); }
}

// ---------------------------------------------------------------- cibles de surface : navires et installations
const cibles = [], _cv = V(), _cw = V();
class Cible {
  constructor(key, x, z, yaw, o = {}) {
    const d = DECOR[key]; this.key = key; this.def = d; this.type = { nom: d.nom, hp: d.pv, dmg: 3 }; this.isSurface = true; this.team = 1; this.as = null;
    this.navire = d.type === 'navire'; this.pos = V(x, this.navire ? 0 : terrainH(x, z) - 0.2, z); this.yaw = yaw; this.speed = this.navire ? d.vitesse : 0;
    this.fwd = V(-Math.sin(yaw), 0, -Math.cos(yaw)); this.vel = this.fwd.clone().multiplyScalar(this.speed);
    this.hp = this.hpMax = d.pv; this.alive = true; this.dying = 0; this.dead = false; this.site = o.site || null; this.active = o.active !== false; this.objectif = o.objectif !== false;
    this.tt = Math.random(); this.ft = 1 + Math.random(); this.gi = 0; this.wt = 0; this.smoke = 0; this.side = Math.random() < 0.5 ? 1 : -1;
    this.R = this.navire ? d.longueur / 2 + 20 : d.rayon + 6;
    this.mesh = dmodels[key].clone(true); this.mesh.position.copy(this.pos); this.mesh.rotation.y = yaw; scene.add(this.mesh); cibles.push(this);
  }
  spheres(cb) { // volumes de touche, dans le monde
    if (!this.navire) { cb(this.pos.x, this.pos.y + this.def.hauteur * 0.45, this.pos.z, this.def.rayon); return; }
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    for (const [lx, ly, lz, r] of this.def.spheres) cb(this.pos.x + lx * c + lz * s, this.pos.y + ly, this.pos.z - lx * s + lz * c, r);
  }
  touche(p0, p1) { if (p1.distanceToSquared(this.pos) > (this.R + 60) ** 2) return false; let h = false; this.spheres((x, y, z, r) => { if (!h && segHit(p0, p1, _cv.set(x, y, z), r)) h = true; }); return h; }
  ecart(p) { let d = 1e9; this.spheres((x, y, z, r) => { d = Math.min(d, _cv.set(x, y, z).distanceTo(p) - r); }); return d; }
  hit(dmg) { if (!this.alive || this.dying > 0 || this.dead) return; this.hp -= dmg; if (this.hp <= 0) this.detruit(); }
  detruit() {
    this.hp = 0; kills++; noise(1.0, 120, 0.6, 'lowpass'); shake = Math.min(1, shake + 0.25);
    const n = this.navire ? 5 : 2; for (let i = 0; i < n; i++) explode(_cv.copy(this.pos).addScaledVector(this.fwd, (Math.random() - .5) * (this.navire ? this.def.longueur * 0.7 : 10)).add(V(0, 8 + Math.random() * 10, 0)), this.navire ? 3 : 2);
    if (this.navire) this.dying = 17; else { this.dead = true; this.alive = false; this.mesh.visible = false; this.smoke = 40; }
  }
  update(dt) {
    if (this.dead) { if (this.smoke > 0) { this.smoke -= dt; if (Math.random() < 0.45) puff(_cv.copy(this.pos).add(V((Math.random() - .5) * 10, 4, (Math.random() - .5) * 10)), 0x1c1a18, 16, 3.2, V(3, 18, 0), 24, 0.7); } return; }
    if (this.navire) {
      if (this.dying > 0) { // naufrage : gîte, s'enfonce, brûle
        this.dying -= dt; this.mesh.rotation.z += 0.035 * dt * this.side; this.mesh.rotation.x += 0.012 * dt; this.pos.y -= 1.8 * dt; this.speed *= (1 - dt * 0.5);
        if (Math.random() < 0.6) puff(_cv.copy(this.pos).addScaledVector(this.fwd, (Math.random() - .5) * this.def.longueur * 0.7).add(V(0, 12, 0)), Math.random() < 0.3 ? 0xff9a30 : 0x1c1a18, 18, 2.6, V(3, 15, 0), 26, 0.75, false);
        if (this.dying <= 0) { this.remove(); return; }
      } else {
        const r = Math.hypot(this.pos.x, this.pos.z); let turn = 0;
        if (r > 5600) turn = clamp(wrap(Math.atan2(this.pos.x, this.pos.z) - this.yaw), -1, 1); // reste dans la zone
        else if (terrainH(this.pos.x + this.fwd.x * 520, this.pos.z + this.fwd.z * 520) > 0.5 || terrainH(this.pos.x + this.fwd.x * 260, this.pos.z + this.fwd.z * 260) > 0.5) turn = this.side; // contourne la terre
        this.yaw += turn * 0.06 * dt; this.fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); this.mesh.rotation.y = this.yaw;
      }
      this.vel.copy(this.fwd).multiplyScalar(this.speed); this.pos.addScaledVector(this.vel, dt); this.mesh.position.copy(this.pos);
      this.wt -= dt; if (this.wt <= 0 && this.speed > 2 && player && this.pos.distanceToSquared(player.pos) < 9e6) { this.wt = 0.14; // sillage et vague d'étrave
        puff(_cv.copy(this.pos).addScaledVector(this.fwd, -this.def.longueur * 0.5).setY(1.2), 0xffffff, 12, 3.2, V(), 10, 0.55);
        puff(_cv.copy(this.pos).addScaledVector(this.fwd, this.def.longueur * 0.44).setY(1.5), 0xffffff, 7, 1.0, V(), 12, 0.5); }
    }
    if (!this.active || this.dying > 0 || !player || !player.alive || player.dying > 0 || player.invul > 0 || botte) return;
    const dist = player.pos.distanceTo(this.pos), nd = this.def.dca.length; if (!nd || dist > 1700) return;
    this.tt -= dt; if (this.tt <= 0 && dist < 850) { // traçantes
      this.tt = 0.55 / nd + Math.random() * 0.12; this.gi = (this.gi + 1) % nd; const g = this.def.dca[this.gi], c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      _cw.set(this.pos.x + g[0] * c + g[2] * s, this.pos.y + g[1], this.pos.z - g[0] * s + g[2] * c); _aim.copy(player.pos).addScaledVector(player.vel, dist / 600).sub(_cw).normalize();
      shootFrom(this, _cw, _aim, 0.06); if (dist < 600) noise(0.05, 420, 0.04); }
    this.ft -= dt; if (this.ft <= 0 && nd >= 4 && dist > 300) { // obus de DCA : un éclat près de ta trajectoire
      this.ft = 1.0 + Math.random() * 1.1; _cw.copy(player.pos).addScaledVector(player.vel, dist / 430).add(V((Math.random() - .5) * 120, (Math.random() - .5) * 80, (Math.random() - .5) * 120));
      for (let i = 0; i < 5; i++) puff(_cv.copy(_cw).add(V((Math.random() - .5) * 14, (Math.random() - .5) * 14, (Math.random() - .5) * 14)), 0x24222a, 16, 2.4, V(0, 2, 0), 12, 0.75);
      puff(_cw, 0xffe0a0, 12, 0.15, V(), 60, 1, true); noise(0.25, 200, clamp(0.3 - _cw.distanceTo(player.pos) / 1500, 0.04, 0.3), 'lowpass');
      if (_cw.distanceTo(player.pos) < 27) player.hit(6); }
  }
  remove(silent) { this.alive = false; scene.remove(this.mesh); const i = cibles.indexOf(this); if (i >= 0) cibles.splice(i, 1); }
}
const hostiles = () => { const a = []; for (const e of planes) if (e.team === 1 && e.dying <= 0) a.push(e); for (const c of cibles) if (c.active && c.alive && c.dying <= 0) a.push(c); return a; };
function convoi(keys) { // place les navires sur une route dégagée, devant le joueur
  const f = V(player.fwd.x, 0, player.fwd.z).normalize(); let ox = player.pos.x + f.x * 2600, oz = player.pos.z + f.z * 2600; const rr = Math.hypot(ox, oz); if (rr > 4000) { ox *= 4000 / rr; oz *= 4000 / rr; }
  let best = null;
  for (let t = 0; t < 80 && !best; t++) { const x = ox + (Math.random() - .5) * t * 90, z = oz + (Math.random() - .5) * t * 90, yaw = Math.random() * 6.283, fx = -Math.sin(yaw), fz = -Math.cos(yaw); let ok = Math.hypot(x, z) < 5200;
    for (let d = -700; d <= 3200 && ok; d += 130) for (const o of [-260, 0, 260]) if (terrainH(x + fx * d + fz * o, z + fz * d - fx * o) > 0.5) { ok = false; break; }
    if (ok) best = { x, z, yaw, fx, fz }; }
  if (!best) best = { x: ox, z: oz, yaw: 0, fx: 0, fz: -1 };
  keys.forEach((k, i) => { const back = Math.floor(i / 2) * 320, lat = i % 2 ? 240 : 0; new Cible(k, best.x - best.fx * back + best.fz * lat, best.z - best.fz * back - best.fx * lat, best.yaw); });
}
// roquettes du joueur
const NR = 10, rockets = []; for (let i = 0; i < NR; i++) rockets.push({ on: false, pos: V(), vel: V(), life: 0 });
const rocketMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.18, 2.4, 6).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x26262b }), NR); rocketMesh.frustumCulled = false; scene.add(rocketMesh);
let rockAmmo = 8, rockCd = 0, rockRegen = 0, rockSide = 1;
function fireRocket() {
  if (state !== 'play' || !player || !player.alive || player.dying > 0 || botte || player.auto || rockAmmo <= 0 || rockCd > 0) return;
  const r = rockets.find(x => !x.on); if (!r) return; rockAmmo--; rockCd = 0.28; rockSide *= -1;
  r.pos.set(rockSide * 2.4 * (player.type.echelle || 1), -0.7, -1).applyQuaternion(player.quat).add(player.pos); r.vel.copy(player.fwd).multiplyScalar(player.speed + 310); r.life = 4.5; r.on = true; noise(0.4, 650, 0.22);
}
function boom(p, dmg, rad) {
  explode(p, 2); noise(0.8, 140, 0.5, 'lowpass');
  for (const c of [...cibles]) if (c.active && c.alive && c.dying <= 0) { const d = c.ecart(p); if (d < rad) c.hit(dmg * (d <= 0 ? 1 : 1 - d / rad)); }
  for (const e of [...planes]) if (e.team === 1 && e.dying <= 0 && e.pos.distanceTo(p) < rad * 0.6) e.hit(dmg * 0.7);
}
function updateRockets(dt) {
  rockCd -= dt; if (rockAmmo < 8) { rockRegen += dt; if (rockRegen > 5) { rockRegen = 0; rockAmmo++; } }
  for (let i = 0; i < NR; i++) {
    const r = rockets[i]; if (!r.on) { _m.compose(_s0, _q.identity(), _s0); rocketMesh.setMatrixAt(i, _m); continue; }
    _old.copy(r.pos); r.vel.y -= 9.81 * 0.45 * dt; r.pos.addScaledVector(r.vel, dt); r.life -= dt; puff(_old, 0xeeeeee, 2.5, 0.7, V(), 5, 0.5);
    let hit = r.life <= 0 || r.pos.y < Math.max(0, terrainH(r.pos.x, r.pos.z));
    if (!hit) for (const c of cibles) if (c.active && c.alive && c.dying <= 0 && c.touche(_old, r.pos)) { hit = true; break; }
    if (!hit) for (const e of planes) if (e.team === 1 && e.dying <= 0 && segHit(_old, r.pos, e.pos, (e.type.rayon || 8.5) + 3)) { hit = true; break; }
    if (hit) { r.on = false; boom(r.pos, 190, 32); _m.compose(_s0, _q.identity(), _s0); rocketMesh.setMatrixAt(i, _m); continue; }
    _q.setFromUnitVectors(_z, _a.copy(r.vel).normalize()); _m.compose(r.pos, _q, _s1); rocketMesh.setMatrixAt(i, _m);
  }
  rocketMesh.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- IA
const _d = V(), _aim = V(), _l = V(), _D = V(), _fh = V(), _rh = V(), _qi = new THREE.Quaternion();
// Pilote un avion vers une direction : il roule pour amener la cible « au-dessus » du nez, puis tire sur le manche.
function steer(pl, D, gain = 1) {
  _l.copy(D).normalize().applyQuaternion(_qi.copy(pl.quat).invert());
  const f = -_l.z, off = Math.atan2(Math.hypot(_l.x, _l.y), f), rollErr = Math.atan2(_l.x, _l.y), w = clamp(off / 0.3, 0, 1);
  pl.in.roll = clamp((rollErr * w - pl.bank * (1 - w) * 0.7) * 1.5, -1, 1);
  const al = Math.cos(rollErr);
  pl.in.pitch = clamp(off < 0.3 ? Math.atan2(_l.y, Math.max(f, 0.01)) * 5 : (al > 0.25 ? Math.min(1, off * 2.5) * al : 0.12), -1, 1) * gain;
  return off;
}
const STYLES = {
  gerfaut: { evade: ['break', 'break', 'splitS'], extend: 2.8, zoom: true },   // lourd : passe, s'éloigne en montant, revient
  vautour: { evade: ['break', 'splitS'], extend: 3.2, zoom: true },
  harfang: { evade: ['climb', 'splitS', 'break'], extend: 2.4, zoom: true },   // intercepteur : joue l'altitude
  effraie: { evade: ['scissors', 'barrel', 'climb', 'break'], extend: 1.0, zoom: false }, // agile : reste au contact
  circaete: { evade: ['scissors', 'barrel', 'break', 'climb'], extend: 0.8, zoom: false },
  epervier: { evade: ['scissors', 'break', 'barrel'], extend: 1.2, zoom: false },
  autour: { evade: ['break', 'barrel'], extend: 1.8, zoom: false },
  piegrieche: { evade: ['break', 'climb'], extend: 2.0, zoom: false },
  def: { evade: ['break', 'scissors'], extend: 1.6, zoom: false },
};
function horiz(pl) { _fh.set(pl.fwd.x, 0, pl.fwd.z); if (_fh.lengthSq() < 1e-4) _fh.set(0, 0, -1); _fh.normalize(); _rh.crossVectors(_fh, _AY).normalize(); }
function think(e, dt, ts) {
  const ai = e.ai, inp = e.in, st = STYLES[e.key] || STYLES.def;
  inp.boost = false; inp.brake = false; inp.fire = false;
  if (e.auto) return;
  horiz(e);
  if (e.type.role === 'bombardier') { // tient son cap et son altitude, se défend à la tourelle
    const far = Math.hypot(e.pos.x, e.pos.z) > 4500;
    if (far) _D.set(-e.pos.x, 0, -e.pos.z).normalize(); else _D.copy(_fh).addScaledVector(_rh, 0.03);
    _D.y = clamp(((ai.alt || 700) - e.pos.y) / 400, -0.3, 0.3); steer(e, _D, 0.6);
    ai.tt = (ai.tt || 0) - dt;
    if (player && player.alive && player.dying <= 0 && ts > 0.9 && ai.tt <= 0 && e.type.tourelles.length) {
      const dist = player.pos.distanceTo(e.pos);
      if (dist < 520 && player.invul <= 0) { ai.tt = e.type.rof; ai.ti = ((ai.ti || 0) + 1) % e.type.tourelles.length; const t = e.type.tourelles[ai.ti];
        _l.set(t[0], t[1], t[2]).applyQuaternion(e.quat).add(e.pos); _aim.copy(player.pos).addScaledVector(player.vel, dist / 600).sub(_l).normalize();
        shootFrom(e, _l, _aim, 0.06); if (dist < 500) noise(0.05, 500, 0.05); }
    }
    return;
  }
  // sécurité d'abord : relief, mer, plafond, zone
  const gh = Math.max(0, terrainH(e.pos.x + e.fwd.x * 380, e.pos.z + e.fwd.z * 380), terrainH(e.pos.x, e.pos.z));
  if (e.pos.y - gh < 210 + Math.max(0, -e.fwd.y) * 420) { steer(e, _D.copy(_fh).addScaledVector(_AY, 0.75)); return; }
  if (Math.hypot(e.pos.x, e.pos.z) > 7000) { steer(e, _D.set(-e.pos.x, 0, -e.pos.z).normalize().addScaledVector(_AY, 0.1)); return; }
  if (!player || !player.alive || player.dying > 0) { steer(e, _D.copy(_fh).addScaledVector(_rh, 0.35), 0.5); return; }
  if (botte && botte.tgt === e) { steer(e, _D.copy(_fh)); return; } // visé par une botte : il se fige en ligne droite, le joueur arrive pile derrière
  ai.t -= dt; ai.cd -= dt;
  _d.copy(player.pos).sub(e.pos); const dist = _d.length();
  const behind = _d.dot(e.fwd) < 0;                       // le joueur est derrière moi
  const pFacing = player.fwd.dot(_d) < -0.8 * dist;        // et pointe vers moi
  const threat = behind && pFacing && dist < 560;
  // l'as a sa propre botte : trop longtemps dans sa queue, il se retrouve dans la tienne
  if (e.as) {
    ai.press = threat && dist < 400 ? ai.press + dt : Math.max(0, ai.press - dt * 0.5);
    if (e.stun > 0 || botte || player.auto) ai.press = 0;
    else if (ai.press > 1.6 && ai.cd <= 0 && ts > 0.9 && player.invul <= 0) { startTrick(e); return; }
  }
  if (ai.mode === 'attack') {
    if (threat) {
      ai.mode = 'evade'; ai.man = st.evade[Math.floor(Math.random() * st.evade.length)];
      if (ai.man === 'splitS' && e.pos.y - gh < 600) ai.man = 'break';
      ai.t = ai.man === 'splitS' ? 1.9 : 1.8 + Math.random() * 1.8; ai.side = Math.random() < 0.5 ? 1 : -1; ai.v = Math.random() * 0.6 - 0.2; ai.ft = 1.1;
    } else if (dist < 130 && !behind) { ai.mode = 'extend'; ai.t = st.extend + Math.random(); }
  } else if (ai.t <= 0) {
    if (ai.mode === 'extend' && st.zoom && dist > 300 && (e.cool || 0) <= 0 && !(botte && botte.tgt === e)) e.auto = { ph: 0, t: 0, acc: 0, dir: Math.random() < 0.5 ? 1 : -1 }; // demi-tour pour revenir
    ai.mode = 'attack';
  }
  const g = 0.62 + 0.38 * ai.skill; // les meilleurs pilotes tirent plus fort sur le manche
  if (ai.mode === 'attack') {
    const tl = dist / (620 + e.speed);
    _aim.copy(player.pos).addScaledVector(player.vel, tl * (dist < 700 ? 1 : 0.4)); _D.copy(_aim).sub(e.pos);
    const off = steer(e, _D, g);
    inp.boost = dist > 800 || (off < 0.5 && dist > 450);
    inp.brake = ai.skill > 0.7 && ((off > 1.1 && dist < 500) || (dist < 220 && e.speed > player.speed + 8));
    inp.fire = off < (0.035 + 0.03 * ai.skill) && dist < 430 && dist > 80 && ts > 0.9;
  } else if (ai.mode === 'evade') {
    if (ai.man === 'scissors') { ai.ft -= dt; if (ai.ft <= 0) { ai.side *= -1; ai.ft = 1.0 + Math.random() * 0.6; } }
    if (ai.man === 'barrel') { inp.roll = ai.side; inp.pitch = 0.6 * g; }
    else if (ai.man === 'splitS') steer(e, _D.copy(_fh).multiplyScalar(-0.7).addScaledVector(_AY, -1), g);
    else if (ai.man === 'climb') { steer(e, _D.copy(_fh).multiplyScalar(0.5).addScaledVector(_AY, 0.75).addScaledVector(_rh, ai.side * 0.6), g); inp.boost = true; }
    else steer(e, _D.copy(_fh).multiplyScalar(0.12).addScaledVector(_rh, ai.side).addScaledVector(_AY, ai.v), g);
    if (ai.man !== 'climb') inp.boost = ai.skill > 0.7;
  } else { steer(e, _D.copy(_fh).addScaledVector(_AY, st.zoom ? 0.32 : 0.04).addScaledVector(_rh, ai.side * 0.08), g); inp.boost = true; }
}
// botte de l'as : une des figures du joueur, qui l'amène derrière lui
function startTrick(e) {
  e.trick = newFigure(e, player, pickFigure(2, e), 190);
  e.ai.cd = 17; e.ai.press = 0; e.ai.mode = 'attack'; e.invul = e.trick.dur + 0.4;
  flash(`${e.as} : ${e.trick.fig.nom} !`, 1900); beep(330, 0.3, 0.22); setTimeout(() => beep(250, 0.35, 0.22), 160);
}
function updateTrick(e, dt) {
  if (runFigure(e, e.trick, dt) || !player.alive) { e.trick = null; }
}

// ---------------------------------------------------------------- entrées
const key = {}; const touch = { fire: false, boost: false, brake: false };
window.addEventListener('keydown', e => { key[e.code] = true; if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); if (e.code === 'KeyE') tryBotte(); if (e.code === 'KeyR') tryTurn(); if (e.code === 'KeyF') fireRocket(); });
window.addEventListener('keyup', e => { key[e.code] = false; });
function hold(id, name) {
  const el = $(id);
  const on = e => { e.preventDefault(); touch[name] = true; el.classList.add('down'); try { el.setPointerCapture(e.pointerId); } catch (_) { } };
  const off = e => { e.preventDefault(); touch[name] = false; el.classList.remove('down'); };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('lostpointercapture', off);
}
hold('fire', 'fire'); hold('boost', 'boost'); hold('brake', 'brake');
$('botte').addEventListener('pointerdown', e => { e.preventDefault(); tryBotte(); });
$('turn').addEventListener('pointerdown', e => { e.preventDefault(); tryTurn(); });
$('rocket').addEventListener('pointerdown', e => { e.preventDefault(); fireRocket(); });
document.addEventListener('contextmenu', e => e.preventDefault()); document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (!(e.target.closest && e.target.closest('#chips'))) e.preventDefault(); }, { passive: false });

// inclinaison
const tilt = { ok: false, raw: null, rot: -Math.PI / 2, phi0: 55 * DEG, roll: 0, pitch: 0, inv: false, events: 0 };
function onOri(e) {
  if (e.beta == null || e.gamma == null) return;
  const b = e.beta * DEG, g = e.gamma * DEG;
  tilt.raw = [Math.cos(b) * Math.sin(g), -Math.sin(b), -Math.cos(b) * Math.cos(g)]; // gravité dans le repère de l'appareil
  tilt.events++; if (tilt.events > 2) tilt.ok = true;
}
function screenVec() { const [dx, dy, dz] = tilt.raw, th = tilt.rot; return [Math.cos(th) * dx + Math.sin(th) * dy, -Math.sin(th) * dx + Math.cos(th) * dy, dz]; }
function calibrate() {
  if (!tilt.raw) return;
  const [dx, dy] = tilt.raw; let best = tilt.rot, bv = 1e9;
  const cands = W >= H ? [Math.PI / 2, -Math.PI / 2] : [0, Math.PI];
  for (const th of cands) { const ys = -Math.sin(th) * dx + Math.cos(th) * dy; if (ys < bv) { bv = ys; best = th; } }
  if (bv > -0.3) { const a = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0); best = -a * DEG; }
  tilt.rot = best;
  const [, ys, zs] = screenVec(); tilt.phi0 = clamp(Math.atan2(-zs, -ys), 5 * DEG, 88 * DEG);
}
function readTilt(dt) {
  if (!tilt.ok || !tilt.raw) return false;
  const [xs, ys, zs] = screenVec();
  const rollA = Math.asin(clamp(xs, -1, 1)); const phi = Math.atan2(-zs, -ys);
  // zone neutre : rien ne bouge tant qu'on reste à moins de 5° en roulis et de 3,5° en tangage
  const zone = (ang, dead, full) => Math.abs(ang) <= dead ? 0 : Math.sign(ang) * Math.min(1, (Math.abs(ang) - dead) / (full - dead));
  let r = zone(rollA, 5 * DEG, 36 * DEG), p = zone(-wrap(phi - tilt.phi0), 3.5 * DEG, 16.5 * DEG);
  r = Math.sign(r) * Math.pow(Math.abs(r), 1.4); // doux près du neutre, franc en butée
  if (tilt.inv) p = -p;
  const k = Math.min(1, dt * 14); tilt.roll += (r - tilt.roll) * k; tilt.pitch += (p - tilt.pitch) * k;
  return true;
}
async function enableTilt() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') return false;
    }
    window.addEventListener('deviceorientation', onOri);
    return true;
  } catch (e) { return false; }
}
// manette tactile de secours
const rudder = { x: 0, id: null };
{ // petit manche de palonnier : correction fine à gauche ou à droite, à plat
  const el = $('rudder'), knob = el.firstElementChild;
  const mv = e => { const r = el.getBoundingClientRect(); rudder.x = clamp((e.clientX - r.left - r.width / 2) / (r.width / 2 - 24), -1, 1); knob.style.transform = `translateX(${rudder.x * (r.width / 2 - 26)}px)`; };
  el.addEventListener('pointerdown', e => { e.preventDefault(); rudder.id = e.pointerId; try { el.setPointerCapture(e.pointerId); } catch (_) { } mv(e); });
  el.addEventListener('pointermove', e => { if (e.pointerId === rudder.id) mv(e); });
  const up = () => { rudder.id = null; rudder.x = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
}
const stick = { on: false, x: 0, y: 0, id: null };
{
  const el = $('stick'), knob = el.firstElementChild;
  const mv = e => { const r = el.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2); const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } stick.x = x; stick.y = y; knob.style.transform = `translate(${x * 45}px,${y * 45}px)`; };
  el.addEventListener('pointerdown', e => { e.preventDefault(); stick.id = e.pointerId; try { el.setPointerCapture(e.pointerId); } catch (_) { } mv(e); });
  el.addEventListener('pointermove', e => { if (e.pointerId === stick.id) mv(e); });
  const up = () => { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
}
$('recal').addEventListener('pointerdown', e => { e.preventDefault(); calibrate(); flash('Recentré', 700); });

function playerInput(dt) {
  const inp = player.in; let r = 0, p = 0;
  if (readTilt(dt)) { r = tilt.roll; p = tilt.pitch; }
  if (stick.on) { r += stick.x; p += (tilt.inv ? 1 : -1) * stick.y * -1; }
  if (key.ArrowLeft || key.KeyA) r -= 1; if (key.ArrowRight || key.KeyD) r += 1;
  if (key.ArrowDown || key.KeyS) p += 1; if (key.ArrowUp || key.KeyW) p -= 1;
  inp.roll = clamp(r, -1, 1); inp.pitch = clamp(p, -1, 1);
  inp.yaw = clamp(rudder.x + (key.KeyV ? 1 : 0) - (key.KeyC ? 1 : 0), -1, 1);
  inp.fire = touch.fire || !!key.Space; inp.boost = touch.boost || !!key.ShiftLeft || !!key.ShiftRight; inp.brake = touch.brake || !!key.ControlLeft || !!key.KeyX;
}
function demoInput(dt) { // pilote automatique pour les essais
  const t = target, inp = player.in; inp.fire = false; inp.boost = false; inp.brake = false; inp.yaw = 0; horiz(player);
  const surf = t && t.isSurface, sol = Math.max(0, terrainH(player.pos.x, player.pos.z), terrainH(player.pos.x + player.fwd.x * 250, player.pos.z + player.fwd.z * 250));
  if (player.pos.y < sol + (surf ? 55 : 260) + Math.max(0, -player.fwd.y) * (surf ? 330 : 400)) { player.demoOut = surf; steer(player, _D.copy(_fh).addScaledVector(_AY, 0.75)); return; }
  if (!t) { steer(player, _D.copy(_fh).addScaledVector(_rh, 0.3), 0.5); return; }
  const dist = t.pos.distanceTo(player.pos);
  if (surf) { // passes d'attaque : piqué, tir, dégagement, on s'éloigne et on recommence
    const dh = Math.hypot(t.pos.x - player.pos.x, t.pos.z - player.pos.z);
    if (player.demoOut) { if (dh > 1500) player.demoOut = false; else { _D.set(player.pos.x - t.pos.x, 0, player.pos.z - t.pos.z).normalize(); if (_D.dot(_fh) < -0.3) _D.copy(_fh); steer(player, _D.addScaledVector(_AY, player.pos.y < t.pos.y + 380 ? 0.35 : 0)); return; } }
    if (dist < 280) { player.demoOut = true; return; }
    _aim.copy(t.pos).addScaledVector(t.vel, dist / 620); _aim.y += t.navire ? 7 : t.def.hauteur * 0.45; const off = steer(player, _D.copy(_aim).sub(player.pos));
    inp.fire = off < 0.05 && dist < 800; if (off < 0.05 && dist < 1000 && dist > 350) fireRocket(); return;
  }
  player.demoOut = false;
  _aim.copy(t.pos).addScaledVector(t.vel, dist / (620 + player.speed)); const off = steer(player, _D.copy(_aim).sub(player.pos));
  inp.boost = dist > 700; inp.fire = off < 0.05 && dist < 520;
  if (botteLevel() >= (+params.get('demo') || 2)) tryBotte();
}

// ---------------------------------------------------------------- botte secrète
let charge = 0, target = null, botte = null, kills = 0;
const botteLevel = () => Math.floor(charge + 1e-6);
// Neuf figures réelles, trois par niveau. Chacune déforme la trajectoire qui mène derrière la cible :
// f = décalage vers l'avant, r = sur le côté, u = vers le haut (en mètres), s va de 0 à 1.
const PI = Math.PI, sq = s => Math.sin(PI * s) ** 2, env = s => Math.sin(PI * s), sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const FIGS = [
  { id: 'yoyoHaut', nom: 'Yo-yo haut', lv: 1, dur: 2.0, roll: s => 1.9 * sq(s), f: (s, o) => { o.u = 80 * sq(s); o.r = 24 * Math.sin(2 * PI * s) * env(s); } },
  { id: 'yoyoBas', nom: 'Yo-yo bas', lv: 1, dur: 2.0, low: true, f: (s, o) => { o.u = -60 * sq(s); o.r = -24 * Math.sin(2 * PI * s) * env(s); } },
  { id: 'barrique', nom: 'Tonneau barriqué', lv: 1, dur: 1.9, ori: 'plan', roll: s => -2 * PI * s, f: (s, o) => { o.r = 32 * Math.sin(2 * PI * s); o.u = 32 * (1 - Math.cos(2 * PI * s)); } },
  { id: 'chandelle', nom: 'Chandelle', lv: 2, dur: 2.3, f: (s, o) => { o.u = 125 * sq(s); o.r = 75 * sq(s); } },
  { id: 'huit', nom: 'Huit paresseux', lv: 2, dur: 2.5, f: (s, o) => { o.u = 55 * Math.sin(2 * PI * s) * env(s); o.r = 80 * sq(s); } },
  { id: 'deporte', nom: 'Tonneau déporté', lv: 2, dur: 2.3, ori: 'plan', roll: s => -2 * PI * s, f: (s, o) => { o.r = 70 * Math.sin(2 * PI * s); o.u = 70 * (1 - Math.cos(2 * PI * s)); } },
  { id: 'boucle', nom: 'Boucle', lv: 3, dur: 2.7, ori: 'plan', f: (s, o, b) => { o.f = b.R * Math.sin(2 * PI * s); o.u = b.R * (1 - Math.cos(2 * PI * s)); } },
  { id: 'avalanche', nom: 'Avalanche', lv: 3, dur: 3.0, ori: 'plan', roll: s => 2 * PI * sm(0.36, 0.64, s), f: (s, o, b) => { o.f = b.R * Math.sin(2 * PI * s); o.u = b.R * (1 - Math.cos(2 * PI * s)); } },
  { id: 'renversement', nom: 'Renversement', lv: 3, dur: 3.0, pivot: true, f: (s, o, b) => { o.u = 190 * Math.pow(sq(s), 0.8); o.f = b.D0 / (2 * PI) * Math.sin(2 * PI * s) * 0.98; } },
];
const lastFig = {};
function pickFigure(lv, pl) {
  let pool = FIGS.filter(f => f.lv === lv); const lowAlt = pl.pos.y - Math.max(0, terrainH(pl.pos.x, pl.pos.z)) < 280;
  if (lowAlt) pool = pool.filter(f => !f.low);
  const key = lv + (pl.isPlayer ? 'p' : 'e'); const p2 = pool.filter(f => f.id !== lastFig[key]); if (p2.length) pool = p2;
  const f = (DEMO && params.get('fig') && FIGS.find(x => x.id === params.get('fig'))) || pool[Math.floor(Math.random() * pool.length)]; lastFig[key] = f.id; return f;
}
function newFigure(pl, tgt, fig, back) {
  const side = Math.random() < 0.5 ? 1 : -1, F0 = pl.fwd.clone(), fh = V(F0.x, 0, F0.z).normalize(), right = V().crossVectors(fh, _AY).normalize();
  const D0 = Math.max(120, Math.hypot(tgt.pos.x - pl.pos.x, tgt.pos.z - pl.pos.z));
  return { t: 0, dur: fig.dur, fig, tgt, back, side, P0: pl.pos.clone(), F0, q0: pl.quat.clone(), D0, R: Math.max(85, D0 / (2 * PI) * 1.25), Fh: V(), Rh: V(), prevRight: right.clone(),
    camOff: V().addScaledVector(right, side * 19).add(V(0, 5, 0)).addScaledVector(fh, -8) };
}
const _E = V(), _m0 = V(), _m1 = V(), _pa = V(), _pb = V(), _pc = V(), _fw = V(), _ac = V(), _U = V(), _rt = V(), _upv = V(), _mb = new THREE.Matrix4(), _qp = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _off = { f: 0, r: 0, u: 0 };
function figPos(b, s, out) {
  const s2 = s * s, s3 = s2 * s;
  out.set(0, 0, 0).addScaledVector(b.P0, 2 * s3 - 3 * s2 + 1).addScaledVector(_m0, s3 - 2 * s2 + s).addScaledVector(_E, -2 * s3 + 3 * s2).addScaledVector(_m1, s3 - s2);
  _off.f = _off.r = _off.u = 0; b.fig.f(s, _off, b);
  out.addScaledVector(b.Fh, _off.f).addScaledVector(b.Rh, _off.r * b.side); out.y += _off.u; return out;
}
// Fait avancer un avion le long de sa figure. L'avion s'incline tout seul : son dos suit la portance (accélération + gravité).
function runFigure(pl, b, dt) {
  const tg = b.tgt, fig = b.fig; b.t += dt / b.dur; const s = Math.min(b.t, 1);
  if (pl.isPlayer && tg.alive && tg.dying <= 0) { // la cible est ramenée à plat, cap figé, pour que l'arrivée soit pile dans sa queue
    _e.set(0, tg.yaw, 0, 'YXZ'); _qt.setFromEuler(_e); tg.quat.slerp(_qt, Math.min(1, dt * 3.5)); tg.rr = 0; tg.pr = 0; tg.syncFromQuat();
  }
  for (const p of pl.props) p.rotation.z += dt * 38 * (p.userData.spin || 1);
  _E.copy(tg.pos).addScaledVector(tg.fwd, -b.back).add(V(0, 1.5, 0));
  b.Fh.set(_E.x - b.P0.x, 0, _E.z - b.P0.z); if (b.Fh.lengthSq() < 1) b.Fh.set(b.F0.x, 0, b.F0.z); b.Fh.normalize(); b.Rh.crossVectors(b.Fh, _AY).normalize();
  const L = b.P0.distanceTo(_E) * 0.6 + 40; _m0.copy(b.F0).multiplyScalar(L); _m1.copy(tg.fwd).multiplyScalar(L);
  const e = 0.012, sa = Math.max(0, s - e), sc = Math.min(1, s + e), h = (sc - sa) / 2;
  figPos(b, sa, _pa); figPos(b, (sa + sc) / 2, _pb); figPos(b, sc, _pc);
  _fw.copy(_pc).sub(_pa); if (_fw.lengthSq() < 1e-6) _fw.copy(pl.fwd); _fw.normalize();
  _ac.copy(_pc).addScaledVector(_pb, -2).add(_pa).multiplyScalar(1 / Math.pow(h * b.dur, 2)); if (_ac.length() > 60) _ac.setLength(60);
  _U.copy(_ac).addScaledVector(_AY, 9.81);
  if (fig.pivot) { // renversement : montée à la verticale, bascule sur l'aile au sommet, piqué, demi-tonneau
    if (s < 0.44) _rt.copy(b.Rh);
    else if (s < 0.56) { const a = PI * sm(0.44, 0.56, s); _fw.copy(_AY).multiplyScalar(Math.cos(a)).addScaledVector(b.Rh, b.side * Math.sin(a)); _upv.copy(b.Fh).negate(); _rt.crossVectors(_fw, _upv).normalize(); }
    else { _rt.copy(b.Rh).negate().applyAxisAngle(_fw, b.side * PI * sm(0.58, 0.8, s)); _rt.addScaledVector(_fw, -_rt.dot(_fw)).normalize(); }
  } else {
    if (fig.ori === 'plan') _rt.copy(b.Rh); // boucles et tonneaux : ailes perpendiculaires au plan de la figure
    else { _ac.y = 0; _U.copy(_ac).multiplyScalar(0.06).addScaledVector(_AY, 9.81); _rt.crossVectors(_fw, _U); if (_rt.length() < 0.06 * _U.length()) _rt.copy(b.prevRight); } // sinon l'avion s'incline vers l'intérieur du virage
    _rt.addScaledVector(_fw, -_rt.dot(_fw)); if (_rt.lengthSq() < 1e-4) _rt.copy(b.prevRight); _rt.normalize();
    if (fig.roll) _rt.applyAxisAngle(_fw, b.side * fig.roll(s));
  }
  b.prevRight.copy(_rt); _upv.crossVectors(_rt, _fw).normalize();
  _mb.makeBasis(_rt, _upv, _fw.clone().negate()); _qp.setFromRotationMatrix(_mb);
  if (pl.isPlayer) _qt.copy(tg.quat); else { _e.set(clamp(tg.pitch, -0.5, 0.5), tg.yaw, 0, 'YXZ'); _qt.setFromEuler(_e); } // le joueur finit exactement dans l'axe de sa cible
  pl.quat.copy(b.q0).slerp(_qp, sm(0, 0.12, s)).slerp(_qt, sm(0.86, 1, s));
  figPos(b, s, _pb); _pb.y = Math.max(_pb.y, Math.max(0, terrainH(_pb.x, _pb.z)) + 40);
  pl.pos.copy(_pb); pl.syncFromQuat();
  if (Math.random() < 0.8) puff(pl.pos, 0xffffff, 3, 0.7, V(), 6, 0.35);
  if (b.t >= 1 || !tg.alive) {
    if (tg.alive) pl.quat.copy(_qt); pl.syncFromQuat(); pl.speed = pl.isPlayer ? tg.speed : Math.max(tg.speed * 1.03, pl.type.cruise * 0.9); pl.vel.copy(pl.fwd).multiplyScalar(pl.speed); pl.rr = 0; pl.pr = 0;
    return true;
  }
  return false;
}
function tryTurn() {
  if (state !== 'play' || botte || !player || !player.alive || player.dying > 0 || player.auto || player.cool > 0) return;
  const side = Math.random() < 0.5 ? 1 : -1, F0 = V(player.fwd.x, 0, player.fwd.z).normalize(), right = V().crossVectors(F0, V(0, 1, 0)).normalize();
  player.auto = { ph: 0, t: 0, acc: 0, dir: side, camOff: V().addScaledVector(right, side * 30).add(V(0, 5, 0)).addScaledVector(F0, 6) };
  let casse = false; for (const e of planes) if (e.trick) { e.trick = null; e.ai.cd = 12; e.ai.press = 0; e.invul = 0; e.speed = Math.max(e.speed, e.type.cruise * 0.9); e.vel.copy(e.fwd).multiplyScalar(e.speed); casse = true; }
  player.invul = 3.2; player.in.fire = false; flash(casse ? 'Demi-tour : botte adverse esquivée' : 'Demi-tour', 1500); beep(520, 0.12, 0.2); setTimeout(() => beep(780, 0.2, 0.2), 110);
}
function tryBotte() {
  if (state !== 'play' || botte || !player || !player.alive || player.dying > 0 || player.auto) return;
  const lv = botteLevel(); if (lv < 1 || !target || !target.alive || target.dying > 0) return;
  if (target.isSurface) { flash('Pas de botte contre une cible de surface', 1400); return; }
  if (target.trick) { flash('Il manœuvre : contre-le par un demi-tour', 1400); return; }
  target.auto = null;
  botte = newFigure(player, target, pickFigure(lv, player), [0, 200, 120, 60][lv]); botte.lv = lv;
  charge = 0; player.invul = botte.dur + 0.6; player.in.fire = false;
  flash(botte.fig.nom, 1500); beep(520, 0.12, 0.2); setTimeout(() => beep(780, 0.2, 0.2), 110);
}
function updateBotte(dt) {
  const b = botte, tg = b.tgt;
  if (runFigure(player, b, dt)) { if (tg.alive) { tg.stun = [0, 1.6, 2.4, 3.4][b.lv] * (tg.as ? 0.5 : 1); tg.ai.press = 0; tg.ai.cd = Math.max(tg.ai.cd, 7); tg.ai.mode = 'attack'; tg.auto = null; } camQ.copy(player.quat); botte = null; }
}

// ---------------------------------------------------------------- partie
let state = 'menu', round = 0, roundT = 0, deadT = 0, roundLoading = false, envSwitch = null, showcase = null, viewed = 'martinet', choice = 'martinet', shake = 0, msgT = 0, time = 0, hitMark = 0;
function flash(txt, ms = 1800) { const m = $('msg'); m.innerHTML = txt; m.classList.add('on'); clearTimeout(msgT); msgT = setTimeout(() => m.classList.remove('on'), ms); }
function spawnRound() {
  const r = ROUNDS[round]; flash(`${r.titre}<br><span style="font-size:14px;font-weight:500;letter-spacing:.04em;text-transform:none">${r.sous}</span>`, 2800);
  const right = V().crossVectors(player.fwd, V(0, 1, 0)).normalize(), f = V(player.fwd.x, 0, player.fwd.z).normalize();
  r.ennemis.forEach((d, i) => {
    const e = new Plane(d.t, 1); e.ai.skill = d.skill; e.ai.ph = Math.random() * 6; e.as = d.as || null; if (d.pv) e.hp = e.hpMax = d.pv;
    const off = (i - (r.ennemis.length - 1) / 2) * 320, bomb = e.type.role === 'bombardier';
    e.pos.copy(player.pos).addScaledVector(f, bomb ? 1500 : 1750).addScaledVector(right, off + (bomb ? -700 : 0)); e.pos.y = clamp(player.pos.y + (bomb ? -40 : 80), 350, 1500);
    e.yaw = player.yaw + (bomb ? -Math.PI / 2 : Math.PI); e.ai.alt = e.pos.y; e.orient(); planes.push(e); // le bombardier traverse, les chasseurs arrivent de face
  });
  if (r.navires) convoi(r.navires);
  if (r.site) for (const c of cibles) if (c.site === r.site && !c.dead) c.active = true;
  releaseUnused(); if (ROUNDS[round + 1]) ensureModels(ROUNDS[round + 1].ennemis.map(d => d.t)).catch(() => { });
}
function start() {
  for (const p of [...planes]) p.remove(); for (const b of bullets) b.on = false;
  if (showcase) { scene.remove(showcase); showcase = null; }
  envName = ''; setEnv(ROUNDS[clamp((+params.get('manche') || 1) - 1, 0, ROUNDS.length - 1)].env); envSwitch = null; $('fade').classList.remove('on');
  for (const r of rockets) r.on = false; rockAmmo = 8; rockCd = 0;
  player = new Plane(choice, 0); player.isPlayer = true; player.pos.set(0, 650, 2400); player.yaw = 0; player.orient(); planes.push(player);
  camPos.copy(player.pos).add(V(0, 3.4, 14.5)); camQ.copy(player.quat); charge = 0; botte = null; kills = 0; round = clamp((+params.get('manche') || 1) - 1, 0, ROUNDS.length - 1); roundT = 1.2; deadT = 0; target = null; state = 'play'; time = 0;
  $('menu').classList.add('hidden'); $('end').classList.add('hidden'); $('ui').classList.remove('hidden');
  calibrate();
}
function finish(win) {
  state = 'end'; $('ui').classList.add('hidden'); $('end').classList.remove('hidden');
  $('endt').textContent = win ? 'Victoire' : 'Abattu';
  $('endp').textContent = win ? `Les deux as sont tombés. ${kills} avions abattus en ${Math.round(time / 60)} minutes.` : (player && player.deathCause === 'navire' ? 'Tu as percuté un navire.' : player && player.deathCause === 'sol' ? 'Tu as percuté la surface.' : `Tu es tombé à la ${ROUNDS[Math.min(round, ROUNDS.length - 1)].titre.toLowerCase()}, avec ${kills} avion${kills > 1 ? 's' : ''} abattu${kills > 1 ? 's' : ''}.`);
  if (engGain) engGain.gain.value = 0;
}

// ---------------------------------------------------------------- caméra
const camPos = V(), camLook = V(), _up = V(), _t = V();
let camFov = 62; const camQ = new THREE.Quaternion();
function updateCamera(dt) {
  if (VUE && player) { const a = +(params.get('a') || 35) * DEG, r = +(params.get('r') || 20); camera.up.set(0, 1, 0); camera.position.copy(player.pos).add(V(Math.sin(a) * r, +(params.get('h') || 6), Math.cos(a) * r)); camera.lookAt(player.pos); return; }
  if (state === 'menu' || !player) { // hangar : l'avion choisi tourne lentement, décalé vers la droite de l'écran
    const a = performance.now() / 5200, k = TYPES[viewed].echelle || 1, r = 16.5 * k; camera.up.set(0, 1, 0);
    camera.position.set(Math.sin(a) * r, 700 + r * 0.3, Math.cos(a) * r);
    _t.set(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(-r * 0.3).add(V(0, 700 - 0.4 * k, 0)); camera.lookAt(_t);
    if (showcase) for (const p of showcase.userData.props) p.rotation.z += dt * 9 * (/_B$/.test(p.name) ? -1 : 1);
    if (Math.abs(camera.fov - 50) > 0.05) { camera.fov = 50; camera.updateProjectionMatrix(); } return; }
  const cine = botte || player.auto;
  if (cine) {
    _t.copy(player.pos).add(cine.camOff); camPos.lerp(_t, Math.min(1, dt * 6)); camera.position.copy(camPos); camera.up.set(0, 1, 0); camera.lookAt(player.pos); camFov = lerp(camFov, 48, dt * 4);
  } else {
    const ech = player.type.echelle || 1, back = 14.5 * ech + (player.speed - player.type.cruise) * 0.05;
    if (player.dying > 0 || !player.alive) { // avion perdu : la caméra ne tourne plus avec lui
      _t.copy(player.pos).addScaledVector(player.fwd, -back * 1.6).add(V(0, 6, 0)); camPos.lerp(_t, Math.min(1, dt * 4));
      camera.position.copy(camPos); camera.up.set(0, 1, 0); camera.lookAt(player.pos);
    } else {
      // l'avion reste droit à l'écran, c'est le paysage qui pivote ; un léger retard laisse voir les mouvements
      camQ.slerp(player.quat, Math.min(1, dt * 11));
      camPos.set(0, 3.4 * ech, back).applyQuaternion(camQ).add(player.pos); camera.position.copy(camPos);
      if (shake > 0) { camera.position.add(V((Math.random() - .5) * shake * 1.2, (Math.random() - .5) * shake * 1.2, 0)); shake = Math.max(0, shake - dt * 2.2); }
      camera.up.set(0, 1, 0).applyQuaternion(camQ); camLook.set(0, 2, -70).applyQuaternion(camQ).add(player.pos); camera.lookAt(camLook);
    }
    camFov = lerp(camFov, 58 + clamp((player.speed - player.type.cruise) * 0.28, -4, 14), dt * 3);
  }
  if (Math.abs(camera.fov - camFov) > 0.05) { camera.fov = camFov; camera.updateProjectionMatrix(); }
}

// ---------------------------------------------------------------- HUD
const _pr = V();
function proj(v) { _pr.copy(v).project(camera); return { x: (_pr.x * 0.5 + 0.5) * W, y: (-_pr.y * 0.5 + 0.5) * H, ok: _pr.z < 1 }; }
function drawHud() {
  const c = hctx; c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, W, H);
  if (state !== 'play' || !player || !player.alive) return;
  c.lineWidth = 2; c.font = '600 11px -apple-system,Segoe UI,sans-serif'; c.textAlign = 'center';
  if (!botte && !player.auto) { // viseur
    const a = proj(_t.copy(player.pos).addScaledVector(player.fwd, 450));
    c.strokeStyle = hitMark > 0 ? '#ffd75a' : 'rgba(255,255,255,.9)'; c.beginPath(); c.arc(a.x, a.y, 13, 0, 7); c.moveTo(a.x - 22, a.y); c.lineTo(a.x - 7, a.y); c.moveTo(a.x + 7, a.y); c.lineTo(a.x + 22, a.y); c.moveTo(a.x, a.y - 22); c.lineTo(a.x, a.y - 7); c.stroke();
    c.fillStyle = c.strokeStyle; c.fillRect(a.x - 1, a.y - 1, 2, 2);
  }
  const foes = hostiles();
  for (const e of foes) {
    if (e.isSurface && !e.objectif && e !== target && e.pos.distanceToSquared(player.pos) > 2.5e6) continue;
    const p = proj(e.isSurface ? _t.copy(e.pos).setY(e.pos.y + 8) : e.pos), isT = e === target, dist = e.pos.distanceTo(player.pos);
    const col = isT ? '#ff5a4a' : (e.isSurface ? 'rgba(255,190,110,.85)' : 'rgba(255,140,120,.8)');
    if (p.ok && p.x > 0 && p.x < W && p.y > 0 && p.y < H) {
      const s = clamp(2600 / dist, 12, 44); c.strokeStyle = col; c.strokeRect(p.x - s, p.y - s, s * 2, s * 2);
      if (isT) {
        c.fillStyle = '#fff'; c.fillText(Math.round(dist) + ' m', p.x, p.y + s + 14);
        if (dist < 700 && !botte) { const l = proj(_t.copy(e.pos).addScaledVector(e.vel, dist / (620 + player.speed))); if (l.ok) { c.strokeStyle = '#ffd75a'; c.beginPath(); c.arc(l.x, l.y, 6, 0, 7); c.stroke(); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(l.x, l.y); c.globalAlpha = 0.5; c.stroke(); c.globalAlpha = 1; } }
      }
    } else if (isT) { // flèche hors écran
      let dx = p.x - W / 2, dy = p.y - H / 2; if (!p.ok) { dx = -dx; dy = -dy; } const a = Math.atan2(dy, dx), R = Math.min(W, H) * 0.36;
      c.save(); c.translate(W / 2 + Math.cos(a) * R, H / 2 + Math.sin(a) * R); c.rotate(a); c.fillStyle = col; c.beginPath(); c.moveTo(16, 0); c.lineTo(-10, -11); c.lineTo(-4, 0); c.lineTo(-10, 11); c.closePath(); c.fill(); c.restore();
    }
  }
  // radar
  const rx = 58, ry = 122, rr = 38;
  if (H > 300) {
    c.fillStyle = 'rgba(8,18,30,.35)'; c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1.5; c.beginPath(); c.arc(rx, ry, rr, 0, 7); c.fill(); c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(rx, ry - 6); c.lineTo(rx - 4, ry + 4); c.lineTo(rx + 4, ry + 4); c.fill();
    for (const e of foes) { const dx = e.pos.x - player.pos.x, dz = e.pos.z - player.pos.z; const cs = Math.cos(player.yaw), sn = Math.sin(player.yaw); let lx = dx * cs - dz * sn, lz = dx * sn + dz * cs; const m = Math.hypot(lx, lz) / 2200; if (m > 1) { lx /= m; lz /= m; } c.fillStyle = e === target ? '#ff5a4a' : '#ffb0a0'; c.beginPath(); c.arc(rx + lx / 2200 * rr, ry + lz / 2200 * rr, 3.2, 0, 7); c.fill(); }
  }
}
const pips = [...document.querySelectorAll('#botte .pips b')];
function updateDom() {
  if (!player) return;
  $('hp').firstElementChild.style.width = (100 * player.hp / player.type.hp) + '%';
  $('boostbar').firstElementChild.style.width = (100 * player.boostE) + '%';
  $('spd').textContent = Math.round(player.speed * 3.6); $('alt').textContent = Math.round(player.pos.y);
  const en = $('enemy'); if (target && target.alive) { en.classList.remove('hidden'); $('ename').textContent = target.as ? `${target.as} · ${target.type.nom}` : target.type.nom; $('ehp').firstElementChild.style.width = (100 * target.hp / (target.hpMax || target.type.hp)) + '%'; } else en.classList.add('hidden');
  pips.forEach((p, i) => p.style.width = (clamp(charge - i, 0, 1) * 100) + '%');
  $('botte').classList.toggle('ready', botteLevel() >= 1 && !botte);
  $('turn').classList.toggle('off', !!player.auto || player.cool > 0);
  $('rockn').textContent = rockAmmo; $('rocket').classList.toggle('off', rockAmmo <= 0);
  const w = $('warn'); let txt = '';
  if (player.pos.y < 130 && player.pitch < 0.05) txt = 'REMONTE'; else if (Math.hypot(player.pos.x, player.pos.z) > 6500) txt = 'RETOUR EN ZONE'; else if (player.speed < 70) txt = 'VITESSE FAIBLE';
  w.textContent = txt; w.classList.toggle('hidden', !txt);
}

// ---------------------------------------------------------------- boucle
const _a = V(), _b = V();
function segHit(p0, p1, c, r) { _a.copy(p1).sub(p0); _b.copy(c).sub(p0); const l2 = _a.lengthSq(); const t = l2 > 0 ? clamp(_b.dot(_a) / l2, 0, 1) : 0; return _b.addScaledVector(_a, -t).lengthSq() < r * r; }
const _old = V();
function step(dt) {
  time += dt;
  const ts = (botte || (player && player.auto)) ? 0.3 : 1; // les autres ralentissent pendant une figure
  // cible : l'ennemi le plus proche devant, sinon le plus proche
  let best = null, bs = 1e9;
  for (const e of hostiles()) { const d = e.pos.distanceTo(player.pos); const sc = d * (player.fwd.dot(_d.copy(e.pos).sub(player.pos)) > 0 ? 1 : 1.6) * (e.isSurface ? (e.objectif ? 1.3 : 2.2) : 1); if (sc < bs) { bs = sc; best = e; } }
  if (!botte) target = best;
  // joueur
  if (player.alive) {
    if (botte) updateBotte(dt);
    else { if (player.dying <= 0) { DEMO ? demoInput(dt) : playerInput(dt); if (Math.hypot(player.pos.x, player.pos.z) > 7500) steer(player, _D.set(-player.pos.x, 0, -player.pos.z).normalize().addScaledVector(_AY, 0.1)); } player.update(dt); }
  }
  for (const e of [...planes]) { if (e.team === 0) continue; if (e.trick && e.dying <= 0) { updateTrick(e, dt * ts); continue; } if (e.dying <= 0) think(e, dt * ts, ts); e.update(dt * ts); }
  for (const c of [...cibles]) c.update(dt * ts); updateRockets(dt);
  if (player.alive && player.dying <= 0 && !botte) for (const c of cibles) if (c.navire && c.alive && player.pos.distanceToSquared(c.pos) < (c.R + 30) ** 2 && c.ecart(player.pos) < 2) { player.hp = 0; player.deathCause = 'navire'; explode(player.pos, 2); noise(0.9, 180, 0.5, 'lowpass'); player.remove(); break; }
  // charge de la botte
  if (target && !target.isSurface && player.alive && !botte) { const d = target.pos.distanceTo(player.pos); if (d < 420) charge = Math.min(3, charge + dt / 2.6); else charge = Math.max(0, charge - dt * 0.18); const lv = botteLevel(); if (lv > (step.lv || 0)) beep(440 + lv * 160, 0.1, 0.12); step.lv = lv; } else if (!botte) { charge = Math.max(0, charge - dt * 0.18); step.lv = botteLevel(); }
  // balles
  let n = 0; hitMark -= dt;
  for (let i = 0; i < NB; i++) {
    const b = bullets[i]; if (!b.on) { _m.compose(_s0, _q.identity(), _s0); bulletMesh.setMatrixAt(i, _m); continue; }
    const k = b.team === 0 ? 1 : ts; _old.copy(b.pos); b.pos.addScaledVector(b.vel, dt * k); b.life -= dt * k;
    if (b.life <= 0 || b.pos.y < 0) { b.on = false; if (b.pos.y < 0) puff(V(b.pos.x, 1, b.pos.z), 0xffffff, 5, 0.4, V(0, 8, 0), 10, 0.6); continue; }
    for (const p of planes) { if (p.team === b.team || p.dying > 0) continue; if (segHit(_old, b.pos, p.pos, p.isPlayer ? 3.6 : (p.type.rayon || 8.5))) { p.hit(b.dmg); b.on = false; if (!p.isPlayer) { hitMark = 0.12; if ((n++) < 1) noise(0.03, 2400, 0.1, 'highpass'); } break; } }
    if (b.on && b.team === 0) for (const c of cibles) if (c.active && c.alive && c.dying <= 0 && c.touche(_old, b.pos)) { c.hit(b.dmg); b.on = false; hitMark = 0.12; puff(b.pos, 0xffe2a0, 5, 0.2, V(), 22, 1, true); if ((n++) < 1) noise(0.03, 1800, 0.08, 'highpass'); break; }
    if (!b.on) { _m.compose(_s0, _q.identity(), _s0); bulletMesh.setMatrixAt(i, _m); continue; }
    _q.setFromUnitVectors(_z, _a.copy(b.vel).normalize()); _m.compose(b.pos, _q, _s1); bulletMesh.setMatrixAt(i, _m);
  }
  bulletMesh.instanceMatrix.needsUpdate = true;
  // particules
  for (const p of parts) { if (p.life <= 0) continue; p.life -= dt; if (p.life <= 0) { p.s.visible = false; continue; } p.s.position.addScaledVector(p.vel, dt); p.s.scale.addScalar(p.grow * dt); p.s.material.opacity = p.a * (p.life / p.max); }
  // manches
  if (!player.alive) { deadT += dt; if (deadT > 1.8 && state === 'play') finish(false); return; }
  if (player.dying > 0) return;
  const foes = planes.filter(p => p.team === 1).length + cibles.filter(c => c.active && c.objectif && c.alive && c.dying <= 0).length;
  if (envSwitch) { // changement de secteur : fondu, nouveau décor, le joueur repart du point de départ
    envSwitch.t += dt;
    if (envSwitch.t > 0.6 && !envSwitch.done) { envSwitch.done = true; setEnv(envSwitch.env); for (const b of bullets) b.on = false; for (const r of rockets) r.on = false;
      player.pos.set(0, 650, 2400); _e.set(0, 0, 0, 'YXZ'); player.quat.setFromEuler(_e); player.syncFromQuat(); player.speed = player.type.cruise; player.rr = player.pr = 0; camQ.copy(player.quat); camPos.copy(player.pos).add(V(0, 3.4, 14.5)); }
    if (envSwitch.t > 0.9) { $('fade').classList.remove('on'); flash('Secteur : ' + ENVS[envSwitch.env].nom, 1800); envSwitch = null; roundT = 2.0; }
    return;
  }
  if (foes === 0) {
    roundT -= dt;
    if (roundT <= 0) {
      if (round >= ROUNDS.length) { finish(true); return; }
      if (ROUNDS[round].env !== envName) { envSwitch = { t: 0, env: ROUNDS[round].env }; $('fade').classList.add('on'); return; }
      const need = ROUNDS[round].ennemis.map(d => d.t);
      if (!need.every(k => models[k])) { if (!roundLoading) { roundLoading = true; ensureModels(need).catch(() => { }).then(() => { roundLoading = false; }); } return; } // modèles pas encore arrivés
      spawnRound(); round++; roundT = 2.5; if (round > 1) player.hp = Math.min(player.type.hp, player.hp + player.type.hp * 0.4);
    }
  } else roundT = 2.5;
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  if (state === 'play') { const n = DEMO ? (+params.get('vite') || 1) : 1; for (let i = 0; i < n && state === 'play'; i++) step(n > 1 ? 0.033 : dt); }
  else { for (const p of parts) { if (p.life > 0) { p.life -= dt; if (p.life <= 0) p.s.visible = false; } } }
  updateCamera(dt);
  sky.position.copy(camera.position); sea.position.set(Math.round(camera.position.x / 500) * 500, 0, Math.round(camera.position.z / 500) * 500);
  seaMat.uniforms.t.value = now / 1000; seaMat.uniforms.cam.value.copy(camera.position);
  if (engGain && state === 'play' && player) { const k = clamp((player.speed - 50) / 140, 0, 1); engOsc.frequency.value = 62 + k * 60; engOsc._o2.frequency.value = 31 + k * 30; engFilt.frequency.value = 260 + k * 500; engGain.gain.value = player.alive ? 0.05 + k * 0.05 : 0; }
  renderer.render(scene, camera); drawHud(); if (state === 'play') updateDom();
}

// ---------------------------------------------------------------- modèles, chargés à la demande
const loader = new GLTFLoader(), loading = {};
function loadModel(k) {
  if (models[k]) return Promise.resolve(models[k]);
  return loading[k] || (loading[k] = new Promise((res, rej) => loader.load(`./modeles/${k}.glb`, g => {
    g.scene.traverse(o => { if (o.isMesh) { o.frustumCulled = false; const m = o.material; m.envMapIntensity = 1; if (/verre/.test(m.name)) { m.metalness = 0.9; m.roughness = 0.08; } } });
    if (CEL) toCel(g.scene);
    models[k] = g.scene; delete loading[k]; res(g.scene);
  }, undefined, e => { delete loading[k]; rej(e); })));
}
const ensureModels = keys => Promise.all([...new Set(keys)].map(loadModel));
const loadDecor = k => dmodels[k] ? Promise.resolve() : new Promise((res, rej) => loader.load(`./modeles/decor/${k}.glb`, g => { g.scene.traverse(o => { if (o.isMesh) o.frustumCulled = false; }); if (CEL) toCel(g.scene, outlineBig); dmodels[k] = g.scene; res(); }, undefined, rej));
function disposeModel(k) {
  const m = models[k]; if (!m) return; delete models[k];
  m.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material !== outlineMat) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } } });
}
function releaseUnused() { // libère la mémoire des avions qui ne reviendront plus dans la partie
  const keep = new Set([choice]); for (const p of planes) keep.add(p.key); for (let i = round; i < ROUNDS.length; i++) for (const d of ROUNDS[i].ennemis) keep.add(d.t);
  for (const k of Object.keys(models)) if (!keep.has(k)) disposeModel(k);
}

// ---------------------------------------------------------------- hangar
const STATS = [['Vitesse', t => (t.vmax - 95) / 75], ['Maniabilité', t => (t.turn - 0.25) / 0.85], ['Blindage', t => t.hp / 200], ['Armement', t => t.role === 'bombardier' ? t.tourelles.length / 5 : (t.dmg / t.rof) / 160]];
function showPlane(k) {
  viewed = k; const t = TYPES[k], ok = PILOTABLES.includes(k); if (ok) choice = k;
  document.querySelectorAll('.chip').forEach(c => c.classList.toggle('sel', c.dataset.plane === k));
  $('pnom').textContent = t.nom; $('prole').textContent = (t.camp === 'a' ? 'Ton camp' : 'Camp adverse') + ' · ' + (t.role === 'bombardier' ? 'bombardier' : 'chasseur');
  $('pdesc').textContent = t.desc; $('pstats').innerHTML = STATS.map(([n, f]) => `<div class="st"><span>${n}</span><i><b style="width:${Math.round(clamp(f(t), 0.06, 1) * 100)}%"></b></i></div>`).join('');
  $('go').disabled = !ok || !ready; $('go').textContent = ok ? 'Décoller' : 'Non pilotable';
  loadModel(k).then(m => {
    if (viewed !== k || state !== 'menu') return;
    if (showcase) scene.remove(showcase);
    showcase = m.clone(true); showcase.position.set(0, 700, 0); showcase.rotation.set(0.06, 0, -0.12); showcase.userData.props = [];
    showcase.traverse(o => { if (o.name && /helice/i.test(o.name) && !(o.parent && /helice/i.test(o.parent.name))) showcase.userData.props.push(o); });
    scene.add(showcase);
    for (const x of Object.keys(models)) if (x !== k && x !== choice) disposeModel(x);
  }).catch(e => { $('load').textContent = 'Modèle introuvable : ' + t.nom; });
}
function openMenu() {
  for (const p of [...planes]) p.remove(); player = null; state = 'menu';
  $('end').classList.add('hidden'); $('ui').classList.add('hidden'); $('menu').classList.remove('hidden'); $('fade').classList.remove('on'); if (engGain) engGain.gain.value = 0; setEnv('archipel'); showPlane(choice);
}
{
  const box = $('chips'), groupes = [['Ton escadrille', k => PILOTABLES.includes(k)], ['Bombardiers alliés', k => TYPES[k].camp === 'a' && TYPES[k].role === 'bombardier'], ['Camp adverse', k => TYPES[k].camp === 'e']];
  for (const [titre, f] of groupes) {
    const l = document.createElement('span'); l.className = 'grp'; l.textContent = titre; box.appendChild(l);
    for (const k of Object.keys(TYPES).filter(f)) { const c = document.createElement('button'); c.className = 'chip ' + (TYPES[k].camp === 'a' ? 'a' : 'e'); c.dataset.plane = k; c.textContent = TYPES[k].nom; c.addEventListener('click', () => showPlane(k)); box.appendChild(c); }
  }
}
let ready = false;
async function go() {
  if (!ready || !PILOTABLES.includes(choice)) return;
  muted = $('nosound').checked; tilt.inv = $('invp').checked; audioInit(); if (actx && actx.state === 'suspended') actx.resume();
  const okT = await enableTilt();
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => { }); } catch (e) { }
  $('load').textContent = 'Chargement…';
  try { await ensureModels([choice, ...ROUNDS[clamp((+params.get('manche') || 1) - 1, 0, ROUNDS.length - 1)].ennemis.map(d => d.t)]); } catch (e) { $('load').textContent = 'Erreur de chargement des modèles'; return; }
  $('load').textContent = ''; start();
  // si aucun capteur ne répond, on affiche la manette tactile
  const touchDev = matchMedia('(pointer:coarse)').matches;
  setTimeout(() => { if (!tilt.ok && touchDev) { stick.on = true; document.body.classList.add('stick'); $('stick').classList.remove('hidden'); $('recal').classList.add('hidden'); flash(okT ? 'Capteur de mouvement muet : manette tactile' : 'Inclinaison refusée : manette tactile', 2600); } else if (tilt.ok) calibrate(); }, 900);
  if (!touchDev) $('recal').classList.add('hidden');
}
$('go').addEventListener('click', go);
$('again').addEventListener('click', () => { ensureModels([choice, ...ROUNDS[0].ennemis.map(d => d.t)]).then(start); });
$('hangar').addEventListener('click', openMenu);

(async () => {
  try {
    await null; // laisse le reste du fichier s'installer
    await Promise.all(Object.keys(DECOR).map(loadDecor)); setEnv(params.get('env') && ENVS[params.get('env')] ? params.get('env') : 'archipel');
    if (VUE) { choice = viewed = VUE; muted = true; await ensureModels([VUE]); ready = true; start(); state = 'vue'; $('ui').classList.add('hidden');
      if (params.get('env') && ENVS[params.get('env')]) setEnv(params.get('env')); if (params.get('pos')) { const q = params.get('pos').split(',').map(Number); player.pos.set(q[0], q[1], q[2]); player.mesh.position.copy(player.pos); }
      if (params.get('cible')) for (const c of cibles) c.active = true; if (params.get('navire')) new Cible(params.get('navire'), player.pos.x, player.pos.z - 260, 1.2);
      window.__game.ready = true; return; }
    if (DEMO) { muted = true; if (params.get('avion') && PILOTABLES.includes(params.get('avion'))) choice = params.get('avion'); await ensureModels([choice, ...ROUNDS[clamp((+params.get('manche') || 1) - 1, 0, ROUNDS.length - 1)].ennemis.map(d => d.t)]); ready = true; window.__game.ready = true; start(); return; }
    ready = true; $('load').textContent = ''; showPlane(params.get('avion') && TYPES[params.get('avion')] ? params.get('avion') : 'martinet'); window.__game.ready = true;
  } catch (e) { $('load').textContent = 'Erreur de chargement des modèles : ' + (e && e.message || e); }
})();

window.__game = { ready: false, get state() { return state; }, get player() { return player; }, get planes() { return planes; }, get round() { return round; }, get charge() { return charge; }, get botte() { return botte; }, tilt, tryBotte, tryTurn, startTrick, showPlane, get models() { return models; }, get cibles() { return cibles; }, get env() { return envName; }, setEnv, fireRocket, get rockAmmo() { return rockAmmo; }, setCharge: v => { charge = v; } };
requestAnimationFrame(frame);
