// Builds the delivery rider in 3D and renders any moment of any movement. See README.md.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const W = 240, H = 208;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W * 3, H * 3); renderer.setClearColor(0, 0);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.02;
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04).texture;
scene.environmentIntensity = .55;
const key = new THREE.DirectionalLight(0xfff2e2, 2.6); key.position.set(-1.2, 5, 4); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; key.shadow.normalBias = .02;
Object.assign(key.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5 }); scene.add(key);
const rim = new THREE.DirectionalLight(0xbcc8ff, 1.4); rim.position.set(1, 3, -4); scene.add(rim);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.ShadowMaterial({ opacity: .26 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const camera = new THREE.PerspectiveCamera(18, W / H, .1, 40);
camera.position.set(0, 2.9, 9); camera.lookAt(0, .63, 0);

const mat = (color, roughness = .55, metalness = 0, more = {}) => new THREE.MeshPhysicalMaterial({ color, roughness, metalness, ...more });
const M = {
  red: mat(0xd01338, .28, .1, { clearcoat: 1, clearcoatRoughness: .15 }), jacket: mat(0xd61f45, .78), jacketDark: mat(0x9f1030, .8),
  navy: mat(0x2a2490, .4, 0, { clearcoat: .5 }), jeans: mat(0x2b3a66, .85), black: mat(0x15161d, .6), rubber: mat(0x17181d, .9),
  chrome: mat(0xd9dee8, .18, 1), steel: mat(0x7b8294, .4, .85), skin: mat(0xcb8d60, .6), white: mat(0xffffff, .45),
  helmet: mat(0xff9a00, .25, 0, { clearcoat: 1, clearcoatRoughness: .08 }), shoe: mat(0xf1f1f4, .6), hair: mat(0x1b1210, .8),
  lamp: mat(0xfff3c4, .2, 0, { emissive: 0xffd66b, emissiveIntensity: 1.1 }), tail: mat(0xff2a2a, .3, 0, { emissive: 0xff1a1a, emissiveIntensity: .8 }),
  star: mat(0xffc629, .3, .1, { emissive: 0xffa800, emissiveIntensity: .55 }), visor: mat(0x20242f, .08, .2, { transparent: true, opacity: .5 })
};
const mesh = (geo, m, parent, p, r) => {
  const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true;
  if (p) o.position.set(...p); if (r) o.rotation.set(...r); parent.add(o); return o;
};
const box = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 5, r);
const tube = (pts, r, m, parent) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), 32, r, 12), m, parent);

/* ---------- motorbike: x forward, wheels on y = 0 ---------- */
const bikeRoll = new THREE.Group(), bike = new THREE.Group(); bikeRoll.add(bike);
const wheels = [-.68, .68].map((x) => {
  const g = new THREE.Group(); g.position.set(x, .31, 0); bike.add(g);
  mesh(new THREE.TorusGeometry(.245, .066, 18, 48), M.rubber, g); mesh(new THREE.TorusGeometry(.185, .017, 12, 48), M.chrome, g);
  mesh(new THREE.CylinderGeometry(.05, .05, .13, 20), M.steel, g, [0, 0, 0], [Math.PI / 2, 0, 0]);
  mesh(new THREE.CylinderGeometry(.1, .1, .02, 28), M.chrome, g, [0, 0, .05], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; mesh(new THREE.CylinderGeometry(.0085, .0085, .19, 6), M.chrome, g, [Math.cos(a) * .1, Math.sin(a) * .1, 0], [0, 0, a - Math.PI / 2]); }
  return g;
});
const fender = (x, from, len) => { const f = mesh(new THREE.TorusGeometry(.335, .05, 10, 28, len), M.red, bike, [x, .31, 0], [0, 0, from]); f.scale.z = 1.5; };
fender(-.68, 1.0, 1.7); fender(.68, .55, 1.6);
for (const z of [.085, -.085]) {
  tube([[.68, .31, z], [.56, .62, z], [.47, .92, z]], .025, M.chrome, bike);
  tube([[-.68, .31, z], [-.42, .36, z], [-.1, .34, z]], .025, M.steel, bike);
  tube([[-.66, .33, z * 1.2], [-.52, .68, z * 1.2]], .03, M.chrome, bike);
}
tube([[-.55, .7, 0], [-.1, .66, 0], [.44, .82, 0]], .04, M.steel, bike);
tube([[.4, .8, 0], [.22, .4, 0], [-.1, .32, 0]], .032, M.steel, bike);
mesh(box(.36, .27, .24, .06), M.steel, bike, [.06, .43, 0]);
for (let i = 0; i < 4; i++) mesh(box(.23, .018, .29, .006), M.chrome, bike, [.1, .5 + i * .035, 0]);
mesh(new THREE.CylinderGeometry(.09, .09, .27, 24), M.chrome, bike, [-.02, .4, 0], [Math.PI / 2, 0, 0]);
tube([[.18, .42, .13], [.12, .27, .16], [-.3, .27, .17], [-.86, .37, .17]], .034, M.chrome, bike);
{ // tank
  const t = mesh(new THREE.SphereGeometry(.2, 32, 20), M.red, bike, [.2, .81, 0], [0, 0, .16]); t.scale.set(1.35, .74, .78);
  const s = mesh(new THREE.SphereGeometry(.203, 32, 20), M.white, bike, [.2, .81, 0], [0, 0, .16]); s.scale.set(1.3, .16, .795);
}
mesh(box(.42, .17, .19, .06), M.red, bike, [-.36, .68, 0], [0, 0, -.12]);
mesh(box(.7, .1, .25, .048), M.black, bike, [-.32, .795, 0], [0, 0, -.03]);
tube([[.43, .96, .36], [.47, 1.03, .22], [.46, 1.0, 0], [.47, 1.03, -.22], [.43, .96, -.36]], .019, M.chrome, bike);
for (const z of [.34, -.34]) mesh(new THREE.CapsuleGeometry(.03, .1, 6, 12), M.black, bike, [.435, .975, z], [Math.PI / 2 - .2 * Math.sign(z), 0, 0]);
for (const z of [.25, -.25]) { tube([[.47, 1.03, z], [.5, 1.16, z * 1.25]], .009, M.chrome, bike); const r = mesh(new THREE.SphereGeometry(.055, 20, 14), M.black, bike, [.5, 1.19, z * 1.3]); r.scale.set(.35, .8, 1.2); }
mesh(new THREE.SphereGeometry(.105, 28, 20), M.chrome, bike, [.57, .89, 0]).scale.set(.9, 1, 1);
mesh(new THREE.SphereGeometry(.088, 28, 20), M.lamp, bike, [.61, .89, 0]).scale.set(.75, 1, 1);
mesh(box(.05, .07, .14, .02), M.tail, bike, [-.75, .71, 0]);
tube([[-.4, .82, .1], [-.78, .86, .1]], .014, M.chrome, bike); tube([[-.4, .82, -.1], [-.78, .86, -.1]], .014, M.chrome, bike);
for (const z of [.15, -.15]) mesh(new THREE.CylinderGeometry(.02, .02, .13, 10), M.black, bike, [.02, .32, z], [Math.PI / 2, 0, 0]);
{ // delivery box
  const g = new THREE.Group(); g.position.set(-.72, 1.1, 0); bike.add(g);
  mesh(box(.5, .46, .5, .05), M.navy, g); mesh(box(.53, .07, .53, .03), M.white, g, [0, .15, 0]);
  const wing = new THREE.Shape(); wing.moveTo(-.15, -.02); wing.lineTo(.17, .07); wing.lineTo(-.02, -.15); wing.lineTo(-.015, -.045); wing.closePath();
  for (const z of [.253, -.253]) mesh(new THREE.ShapeGeometry(wing), new THREE.MeshStandardMaterial({ color: 0xffffff, side: 2, roughness: .6 }), g, [0, -.02, z]);
  mesh(box(.05, .045, .1, .01), M.chrome, g, [.26, .1, 0]);
}

/* ---------- rider: joints in, limbs drawn between them ---------- */
const man = new THREE.Group();
const LIMB = { thigh: .43, shin: .42, upper: .28, fore: .27 };
const limb = (r1, r2, len, m) => { // tapered, joints rounded; +y from start to end
  const g = new THREE.Group(); man.add(g);
  mesh(new THREE.CylinderGeometry(r2, r1, len, 20), m, g, [0, len / 2, 0]); mesh(new THREE.SphereGeometry(r1, 20, 14), m, g); mesh(new THREE.SphereGeometry(r2, 20, 14), m, g, [0, len, 0]);
  return g;
};
const place = (g, a, b) => { g.position.copy(a); g.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); };
const legs = [1, -1].map(() => ({ thigh: limb(.093, .07, LIMB.thigh, M.jeans), shin: limb(.07, .052, LIMB.shin, M.jeans), foot: new THREE.Group() }));
legs.forEach((l) => { man.add(l.foot); mesh(box(.27, .1, .115, .045), M.shoe, l.foot, [.055, -.005, 0]); mesh(box(.28, .035, .12, .015), M.red, l.foot, [.055, -.05, 0]); });
const arms = [1, -1].map(() => ({ upper: limb(.07, .057, LIMB.upper, M.jacket), fore: limb(.056, .045, LIMB.fore, M.jacket), hand: mesh(new THREE.SphereGeometry(.052, 20, 14), M.skin, man) }));
const torso = new THREE.Group(); man.add(torso);
{
  const profile = [[0, -.1], [.13, -.09], [.165, 0], [.158, .14], [.18, .3], [.185, .4], [.14, .49], [.062, .53], [0, .535]].map((p) => new THREE.Vector2(...p));
  const body = mesh(new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(40), 36), M.jacket, torso); body.scale.set(.76, 1, 1.05);
  const band = mesh(new THREE.CylinderGeometry(.176, .167, .055, 36, 1, true), M.white, torso, [0, .22, 0]); band.scale.set(.775, 1, 1.07);
  mesh(new THREE.CylinderGeometry(.158, .162, .05, 36), M.black, torso, [0, .02, 0]).scale.set(.79, 1, 1.07);
  const collar = mesh(new THREE.TorusGeometry(.072, .022, 10, 28), M.jacketDark, torso, [0, .515, 0], [Math.PI / 2, 0, 0]);
  mesh(new THREE.CylinderGeometry(.052, .056, .12, 18), M.skin, torso, [0, .55, 0]);
}
const head = new THREE.Group(); man.add(head);
{
  mesh(new THREE.SphereGeometry(.128, 32, 24), M.skin, head, [.012, .1, 0]).scale.set(.95, 1.12, .9);
  mesh(new THREE.SphereGeometry(.024, 14, 10), M.skin, head, [.137, .085, 0]);
  for (const z of [.048, -.048]) { mesh(new THREE.SphereGeometry(.021, 14, 10), M.white, head, [.115, .118, z]); mesh(new THREE.SphereGeometry(.012, 12, 8), M.hair, head, [.133, .118, z]); }
  mesh(new THREE.TorusGeometry(.036, .008, 8, 16, Math.PI), M.jacketDark, head, [.112, .048, 0], [0, Math.PI / 2, Math.PI]);
  const shell = mesh(new THREE.SphereGeometry(.17, 40, 28, 0, Math.PI * 2, 0, Math.PI * .53), M.helmet, head, [-.008, .135, 0], [0, 0, .1]); shell.material.side = 2; shell.scale.set(1.06, 1, .97);
  mesh(new THREE.TorusGeometry(.17, .012, 10, 44), M.black, head, [-.006, .127, 0], [Math.PI / 2, .1, 0]).scale.set(1.05, .96, 1);
  const peak = mesh(new THREE.SphereGeometry(.13, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2), M.helmet, head, [.12, .15, 0], [0, 0, -.12]); peak.scale.set(1, .2, .95);
  const stripe = mesh(new THREE.TorusGeometry(.172, .017, 8, 36, Math.PI * .95), M.white, head, [-.008, .14, 0], [0, 0, .16]); stripe.scale.x = 1.06;
  for (const z of [.118, -.118]) tube([[0, .13, z * 1.2], [.03, .03, z], [.05, -.022, 0]], .007, M.black, head);
}
const stars = new THREE.Group(); scene.add(stars);
{
  const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, r = i % 2 ? .034 : .078; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  for (let i = 0; i < 3; i++) mesh(new THREE.ExtrudeGeometry(s, { depth: .02, bevelEnabled: true, bevelSize: .008, bevelThickness: .008 }), M.star, stars).castShadow = false;
}

const bend = (a, b, l1, l2, pole) => { // the knee or elbow between two joints, towards `pole`; also the reachable end
  const d = b.clone().sub(a), dist = Math.min(d.length(), (l1 + l2) * .999); d.normalize();
  const k = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return { mid: a.clone().addScaledVector(d, k).addScaledVector(p, h), end: a.clone().addScaledVector(d, dist) };
};
/* A pose: hip point, body turn (x, y, z), hands and feet left/right (left = towards +z), head turn, knee and elbow directions. */
function setMan(p) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.body, 'YXZ')), hip = V(...p.hip), at = (x, y, z) => V(x, y, z).applyQuaternion(q).add(hip);
  torso.position.copy(hip); torso.quaternion.copy(q);
  head.position.copy(at(.01, .57, 0)); head.quaternion.copy(q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.head, 'YXZ')));
  [1, -1].forEach((s, i) => {
    const foot = V(...p.feet[i]), hand = V(...p.hands[i]);
    const h = at(0, -.03, .088 * s), knee = bend(h, foot, LIMB.thigh, LIMB.shin, V(...p.knee[i]));
    place(legs[i].thigh, h, knee.mid); place(legs[i].shin, knee.mid, knee.end);
    legs[i].foot.position.copy(knee.end); legs[i].foot.rotation.set(...p.toes[i], 'YXZ');
    const sh = at(0, .425, .19 * s), elbow = bend(sh, hand, LIMB.upper, LIMB.fore, V(...p.elbow[i]));
    place(arms[i].upper, sh, elbow.mid); place(arms[i].fore, elbow.mid, elbow.end); arms[i].hand.position.copy(elbow.end);
  });
}
const both = (x, y, z) => [[x, y, z], [x, y, -z]];
const RIDE = { hip: [-.2, .93, 0], body: [0, 0, -.2], hands: both(.42, 1.0, .33), feet: both(.04, .41, .19), head: [0, 0, .16], knee: both(1, .3, .25), elbow: both(-.4, -.6, .8), toes: both(0, 0, 0) };
const AIR = { hip: [.02, .8, .55], body: [.55, 0, -.9], hands: [[.75, .85, .95], [.85, 1.1, .3]], feet: [[-.45, .7, .75], [-.3, .95, .3]], head: [0, 0, .5], knee: [[.5, -.8, .3], [.5, -.3, -.3]], elbow: [[0, 0, 1], [0, 1, -1]], toes: [[0, 0, -.8], [0, 0, -.8]] };
// On his back beside the bike, head to the front.
const PI = Math.PI;
const LIE = { hip: [-.02, .17, .88], body: [0, PI, 1.5], hands: [[.62, .08, .32], [.34, .07, 1.44]], feet: [[-.7, .1, .76], [-.8, .1, 1.06]], head: [0, 0, .12], knee: [[.1, 1, .3], [0, 1, 0]], elbow: [[0, .2, -1], [0, .2, 1]], toes: [[.4, PI, .9], [-.3, PI, 1]] };
const SIT = { hip: [0, .17, .9], body: [0, PI, -.12], hands: [[.3, .06, .68], [.3, .06, 1.16]], feet: [[-.55, .08, .76], [-.58, .08, 1.04]], head: [0, .5, -.12], knee: [[0, 1, -.1], [0, 1, .1]], elbow: [[1, .4, -.4], [1, .4, .4]], toes: [[0, PI, 0], [0, PI, 0]] };
const CROUCH = { hip: [-.06, .46, .9], body: [0, 1.25 * PI, -.6], hands: [[-.5, .4, 1.0], [-.24, .4, 1.36]], feet: [[-.26, .06, .84], [-.04, .06, 1.06]], head: [0, 0, .35], knee: [[-1, .2, .5], [-.5, .2, 1]], elbow: [[-.7, .1, -.5], [.6, .1, .7]], toes: [[0, 1.25 * PI, 0], [0, 1.25 * PI, 0]] };
// Facing us, brushing off his jacket. His left (first of each pair) is at -x here.
const STAND = { hip: [-.05, .89, .92], body: [0, 1.5 * PI, 0], hands: [[-.1, 1.05, 1.13], [.03, 1.17, 1.13]], feet: [[-.16, .06, .94], [.07, .06, .94]], head: [0, 0, -.12], knee: [[-.1, 0, 1], [.1, 0, 1]], elbow: [[-1, -.35, .1], [1, -.35, .1]], toes: [[0, 1.5 * PI - .15, 0], [0, 1.5 * PI + .15, 0]] };
// Turned to the bike, both hands on it; his left is at +x.
const grip = (roll, x, y, z) => { const c = Math.cos(roll), s = Math.sin(roll); return [x, y * c - z * s, y * s + z * c]; };
const REACH = (roll) => { const down = Math.min(1, roll / 1.2); return { hip: [0, .89 - .27 * down, .66 + .42 * down], body: [0, .5 * PI, -.3 - .75 * down], hands: [grip(roll, .43, .97, .33), grip(roll, -.3, .8, .13)], feet: [[.13, .06, .66 + .44 * down], [-.15, .06, .76 + .3 * down]], head: [0, 0, .25], knee: [[.3, .1, -1], [-.3, .1, -1]], elbow: [[1, .1, .2], [-1, .1, .2]], toes: [[0, .5 * PI - .15, 0], [0, .5 * PI + .15, 0]] }; };
const LEGOVER = { hip: [-.2, 1.02, .2], body: [.12, .5, -.32], hands: both(.42, 1.0, .33), feet: [[-.12, .1, .42], [-.62, 1.0, .05]], head: [0, -.2, .2], knee: [[1, .2, .4], [.6, .5, .9]], elbow: both(-.4, -.6, .8), toes: [[0, .3, 0], [0, .4, -.6]] };

const mix = (a, b, t) => typeof a === 'number' ? a + (b - a) * t : a.map((v, i) => mix(v, b[i], t));
const pose = (a, b, t) => Object.fromEntries(Object.keys(a).map((k) => [k, mix(a[k], b[k], t)]));
const ease = (t) => t * t * (3 - 2 * t);
const track = (keys, t, blend) => { // keys: [time, value, easing]
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const u = (t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]); return blend(keys[i - 1][1], keys[i][1], (keys[i][2] ?? ease)(u)); }
  return keys[keys.length - 1][1];
};
const DOWN = 1.43, fast = (u) => u * u, up = (pose_, y) => ({ ...pose_, hip: [pose_.hip[0], pose_.hip[1] + y, pose_.hip[2]] });
const root = new THREE.Group(); root.add(bikeRoll, man); scene.add(root);

/* t is 0..1 within the movement. */
function show(name, t) {
  let roll = 0, spin = 0, yaw = -.36, man_ = RIDE, dizzy = null, bob = 0;
  if (name === 'ride') { spin = -t * Math.PI / 4; bob = Math.sin(t * Math.PI * 2) * .008; }
  if (name === 'turn') { yaw = mix(-.36, -Math.PI + .36, ease(t)); }
  if (name === 'down') { // 0.7 s: bike tips towards us, he is thrown clear and lands
    const s = t * .7;
    roll = track([[0, 0], [.34, DOWN, fast], [.43, DOWN - .13], [.52, DOWN, fast]], s, mix);
    man_ = track([[0, RIDE], [.2, AIR], [.4, LIE, fast], [.5, up(LIE, .09)], [.6, LIE, fast]], s, pose);
  }
  if (name === 'dizzy') { roll = DOWN; man_ = { ...LIE, head: [Math.sin(t * Math.PI * 2) * .22, 0, .12] }; dizzy = t; }
  if (name === 'up') { roll = DOWN; man_ = track([[0, LIE], [.32, SIT], [.62, CROUCH], [.88, STAND], [1, STAND]], t, pose); }
  if (name === 'lift') {
    roll = track([[0, DOWN], [.38, DOWN], [.95, 0]], t, mix);
    man_ = t < .38 ? pose(STAND, REACH(DOWN), ease(t / .38)) : REACH(roll);
  }
  if (name === 'mount') man_ = track([[0, REACH(0)], [.5, LEGOVER], [1, RIDE]], t, pose);
  bikeRoll.rotation.x = roll; bike.position.y = bob; wheels.forEach((w) => { w.rotation.z = spin; });
  setMan(up(man_, bob)); root.rotation.y = yaw;
  stars.visible = dizzy !== null;
  if (dizzy !== null) { root.updateMatrixWorld(true); const c = head.localToWorld(V(.02, .32, 0)); c.y = .62; stars.children.forEach((s, i) => { const a = (i + dizzy) * Math.PI * 2 / 3; s.position.set(c.x + Math.cos(a) * .3, c.y + Math.sin(a * 2) * .03, c.z + Math.sin(a) * .22); s.rotation.y = a; }); }
  renderer.render(scene, camera);
}
/* Movements in the order they lie on the sheet: name, frames, loops. */
const PLAN = [['ride', 6, true], ['turn', 12], ['down', 14], ['dizzy', 10, true], ['up', 20], ['lift', 16], ['mount', 11]];
window.renderSheet = (columns, only) => {
  const plan = only ?? PLAN, total = plan.reduce((n, p) => n + p[1], 0), out = document.createElement('canvas');
  out.width = columns * W; out.height = Math.ceil(total / columns) * H; const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; let n = 0;
  for (const [name, frames, loops] of plan) for (let i = 0; i < frames; i++, n++) {
    show(name, loops ? i / frames : frames === 1 ? .5 : i / (frames - 1));
    g.drawImage(renderer.domElement, (n % columns) * W, Math.floor(n / columns) * H, W, H);
  }
  return out.toDataURL('image/png');
};
/* Where the headlight and the far end of its beam are on each frame, in the app's pixels (half the sheet's). */
window.lampPoints = () => {
  const flat = (p) => { const v = bike.localToWorld(p).project(camera); return [Math.round((v.x + 1) * W / 4), Math.round((1 - v.y) * H / 4)]; };
  return PLAN.flatMap(([name, frames, loops]) => Array.from({ length: frames }, (_, i) => {
    show(name, loops ? i / frames : i / (frames - 1)); root.updateMatrixWorld(true);
    return [...flat(V(.68, .89, 0)), ...flat(V(3.3, .45, 0))];
  }));
};
window.renderBig = (name, t) => { show(name, t); return renderer.domElement.toDataURL('image/png'); };
window.ready = true;
