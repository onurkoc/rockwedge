// Tab "3D" (SPEC_ETAPPE2B 3, 4, 6): the scene data (lib/scene-data.js) as Three.js objects, light, colours from the CSS variables,
// edges, highlight of the selected wedge, click on a wedge selects it (raycast), labels as HTML over the drawing area, axes cross,
// camera and fixed views, tool bar. This file is loaded only when the tab is chosen for the first time (dynamic import in main.js).
// Three.js itself: app/lib/three/ (unmodified, SPEC_ETAPPE2B 2).

import * as THREE from 'three';
import { OrbitControls } from '../lib/three/OrbitControls.js';
import { translate } from '../lib/i18n.js';
import { buildScene, viewSetup, edgePrisms, dashChains, explosionOffset, explosionDistance, boltsNoneHint, VIEWS } from '../lib/scene-data.js';
import { turnCamera, choosePivot } from '../lib/orbit.js';
import { wedgeColorVar } from '../lib/colors.js';
import { resultOf } from '../lib/result-view.js';
import { h } from './widgets.js';
import { icon } from './icons.js';
import { createHelpTip } from './help-tip.js';
import { createExportButton } from './export-menu.js';
import { PNG_SCALE } from '../lib/svg-export.js';

const FOV = 35; // degrees (4)
const SVG_NS = 'http://www.w3.org/2000/svg';
const AXES_SIZE = 120; // px of the axes cross (SPEC_ETAPPE2B 12.2)
const ROTATE_SPEED = 0.6; // of a full turn for a drag over the height of the drawing area, SPEC_ETAPPE2B 12.3
const DAMPING = 0.12; // part of the remaining movement that is done per picture (rotation and panning)
const TURN_END = 1e-5; // rad: a smaller remaining rotation is over
const CLICK_PX = 4; // a movement below this many pixels is a click, not a rotation

const v3 = (p) => new THREE.Vector3(p[0], p[1], p[2]);

/** BufferGeometry (not indexed) from triangles [a, b, c]; `normals` (one per triangle) gives flat shading. */
function triangleGeometry(triangles, normals = null) {
  const pos = new Float32Array(triangles.length * 9);
  const nor = normals ? new Float32Array(triangles.length * 9) : null;
  triangles.forEach((t, k) => {
    for (let i = 0; i < 3; i++) {
      pos.set(t[i], k * 9 + i * 3);
      if (nor) nor.set(normals[k], k * 9 + i * 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (nor) g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

/** LineSegments geometry from segments [a, b]. */
function segmentGeometry(segments) {
  const pos = new Float32Array(segments.length * 6);
  segments.forEach(([a, b], k) => {
    pos.set(a, k * 6);
    pos.set(b, k * 6 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return g;
}

/** Segments of a closed or open polyline. */
const polylineSegments = (points, closed) => points.slice(0, closed ? points.length : points.length - 1).map((p, i) => [p, points[(i + 1) % points.length]]);

/**
 * container        element that holds tool bar and drawing area
 * getLang          current language
 * onSelect(code)   a click on a wedge
 * onColorMode(m)   the choice of the colour changed
 * Throws when WebGL is not available (the page then shows APP_WEBGL_UNAVAILABLE).
 */
export function createView3d({ container, getLang, onSelect, onColorMode, onExport = null }) {
  const t = (key, params) => translate(getLang(), key, params);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); // throws without WebGL
  renderer.setClearColor(0x000000, 0);
  const canvasEl = renderer.domElement;
  canvasEl.classList.add('v3-canvas-el');
  canvasEl.setAttribute('tabindex', '0');

  // ---------- state ----------

  let model = null;
  let calc = null;
  let hidden = new Set();
  let selected = null;
  let colorMode = 'code';
  let projection = 'ortho'; // 'ortho' | 'persp'
  let tubeMode = 'transparent'; // 'transparent' | 'wire' | 'off'
  let explosion = 0; // 0 ... 1
  let sceneData = null;
  let lastResult = null;
  let lastHiddenKey = '';
  let pendingFit = true; // Iso and fitted at the first time and after New / Open (SPEC_ETAPPE2B 4)
  let size = { width: 0, height: 0 };
  let needsRender = false;
  let radius = 10; // radius of the scene (for clipping planes and distances)

  const scene = new THREE.Scene();
  const root = new THREE.Group();
  scene.add(root);
  const ambient = new THREE.AmbientLight(0xffffff, 0.9);
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.6); // from the direction of the camera
  scene.add(ambient, keyLight, keyLight.target);

  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  const persp = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1000);
  let camera = ortho;
  let controls = null;
  const target = new THREE.Vector3();
  const pivot = new THREE.Vector3(); // the point of the last rotation (SPEC_ETAPPE2B 16 point 2)
  const turn = { azimuth: 0, polar: 0 }; // rotation that is still to be done (damping)

  // ---------- DOM ----------

  const bar = h('div', { class: 'sketch-bar', role: 'toolbar' });
  const canvas = h('div', { class: 'sketch-canvas v3-canvas' });
  const labelsEl = h('div', { class: 'v3-labels', 'aria-hidden': 'true' });
  const empty = h('div', { class: 'sketch-empty hint' });
  const pivotEl = h('div', { class: 'v3-pivot', 'aria-hidden': 'true' });
  const axesSvg = document.createElementNS(SVG_NS, 'svg');
  axesSvg.setAttribute('class', 'v3-axes');
  axesSvg.setAttribute('width', String(AXES_SIZE));
  axesSvg.setAttribute('height', String(AXES_SIZE));
  axesSvg.setAttribute('viewBox', `0 0 ${AXES_SIZE} ${AXES_SIZE}`);
  const boltNote = h('div', { class: 'v3-bolt-note' });
  canvas.append(canvasEl, labelsEl, pivotEl, axesSvg, boltNote, empty);
  container.replaceChildren(bar, canvas);
  const probe = h('span', { class: 'v3-probe', 'aria-hidden': 'true' });
  container.append(probe);

  const AXES = [
    { key: 'ui.v3.east', vec: () => [1, 0, 0] },
    { key: 'ui.v3.north', vec: () => [0, 1, 0] },
    { key: 'ui.v3.up', vec: () => [0, 0, 1] },
    { key: 'ui.v3.axisName', vec: () => (sceneData ? sceneData.frame.u : null), axis: true },
  ].map((a) => {
    const g = document.createElementNS(SVG_NS, 'g');
    const line = document.createElementNS(SVG_NS, 'line');
    const head = document.createElementNS(SVG_NS, 'polygon');
    const label = document.createElementNS(SVG_NS, 'text');
    g.append(line, head, label);
    g.setAttribute('class', a.axis ? 'v3-axis is-axis' : 'v3-axis');
    axesSvg.append(g);
    return { ...a, g, line, head, label };
  });

  // ---------- colours from the CSS variables (light and dark) ----------

  const colorCache = new Map();
  /** Colour of a CSS variable as it is resolved now (light-dark() included); read through the computed style of a probe element. */
  function cssColor(name) {
    if (colorCache.has(name)) return colorCache.get(name);
    probe.style.color = `var(${name})`;
    const c = new THREE.Color();
    c.setStyle(getComputedStyle(probe).color);
    colorCache.set(name, c);
    return c;
  }

  // ---------- scene objects ----------

  let tubeMesh = null;
  let tubeLines = null;
  const wedgeObjs = new Map(); // code -> { group, mesh, edges, thick, bolts, data }
  const labels = []; // { el, base: Vector3, group, kind }

  function disposeObject(o) {
    o.traverse((c) => {
      if (c.geometry) c.geometry.dispose();
      if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => m.dispose());
    });
  }

  function clearScene() {
    for (const child of [...root.children]) {
      root.remove(child);
      disposeObject(child);
    }
    for (const l of labels) l.el.remove();
    labels.length = 0;
    wedgeObjs.clear();
    tubeMesh = null;
    tubeLines = null;
  }

  function addLabel(text, base, group, kind) {
    const el = h('span', { class: `v3-label v3-label-${kind}`, text });
    labelsEl.append(el);
    const entry = { el, base: v3(base), group, kind };
    labels.push(entry);
    return entry;
  }

  /** Bolt lines as thick solid prisms, one mesh for a list of lines (SPEC_ETAPPE2B 14). */
  function boltMesh(lines, D) {
    const segs = lines.map((l) => [l.a, l.b]);
    const g = triangleGeometry(edgePrisms(segs, 0.007 * D));
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  }

  /** Hint line at the bottom left when bolts are entered but none is drawn (SPEC_ETAPPE2B 14 point 4). */
  function updateBoltNote() {
    boltNote.textContent = sceneData ? (boltsNoneHint(model, sceneData.bolts, getLang()) || '') : '';
  }

  function rebuild() {
    clearScene();
    const result = resultOf(calc);
    if (!result) {
      sceneData = null;
      empty.textContent = t('ui.result.invalid');
      updateBoltNote();
      return;
    }
    empty.textContent = '';
    sceneData = buildScene(model, result, hidden);
    const { tube, wedges, bolts, D } = sceneData;
    // radius of the scene: the largest distance of a fit point from the centre of the tube
    radius = Math.max(D, ...sceneData.fitPoints.map((p) => Math.hypot(p[0] - sceneData.center[0], p[1] - sceneData.center[1], p[2] - sceneData.center[2])));

    tubeMesh = new THREE.Mesh(triangleGeometry(tube.triangles, tube.normals), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
    tubeLines = new THREE.LineSegments(segmentGeometry([...polylineSegments(tube.rings[0], true), ...polylineSegments(tube.rings[1], true), ...tube.longitudinal]), new THREE.LineBasicMaterial({ color: 0xffffff }));
    root.add(tubeMesh, tubeLines);

    for (const w of wedges) {
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(triangleGeometry(w.triangles, w.normals), new THREE.MeshLambertMaterial({ color: 0xffffff }));
      mesh.userData.code = w.code;
      const edges = new THREE.LineSegments(segmentGeometry(w.edges), new THREE.LineBasicMaterial({ color: 0x000000 }));
      group.add(mesh, edges);
      const wb = bolts.filter((b) => b.wedge === w.code);
      let boltObj = null;
      if (wb.length) {
        boltObj = boltMesh(wb, D);
        group.add(boltObj);
        for (const b of wb) addLabel(b.id, b.b, group, 'bolt');
      }
      root.add(group);
      // SPEC_ETAPPE2B 13.2: dashed outline of the excavation face at the original place, only while the wedge is shifted
      const ghost = new THREE.LineSegments(segmentGeometry(dashChains(w.outline, D, 0.05 * D, 0.035 * D)), new THREE.LineBasicMaterial({ color: 0xffffff }));
      root.add(ghost);
      const label = addLabel(w.code, w.apexGlobal, group, 'wedge');
      wedgeObjs.set(w.code, { group, mesh, edges, thick: null, bolts: boltObj, data: w, label, ghost });
    }
    updateBoltNote();
    applyExplosion();
  }

  function applyExplosion() {
    const result = resultOf(calc);
    updateExplosionValue();
    if (!result) return;
    for (const [code, o] of wedgeObjs) {
      const p = result.pyramids.find((q) => q.code === code);
      const off = explosionOffset(result, p, explosion);
      o.group.position.set(off[0], off[1], off[2]);
      o.ghost.visible = explosion > 0;
    }
  }

  /** Next to the slider: the shift in m (t * 0.3 * D). */
  function updateExplosionValue() {
    const result = resultOf(calc);
    explosionValue.textContent = result ? `${explosionDistance(result, explosion).toFixed(2)} m` : '';
  }

  /** Colours, highlight and visibility of the tube: everything that does not change the geometry. */
  function applyAppearance() {
    colorCache.clear();
    const result = resultOf(calc);
    const outline = cssColor('--sketch-outline');
    const accent = cssColor('--color-accent');
    const boltColor = cssColor('--sketch-bolt');
    if (tubeMesh) {
      tubeMesh.material.color.copy(cssColor('--sketch-opening') .clone().lerp(outline, 0.35));
      tubeMesh.visible = tubeMode === 'transparent';
      tubeLines.material.color.copy(outline);
      tubeLines.visible = tubeMode !== 'off';
    }
    for (const [code, o] of wedgeObjs) {
      const p = result.pyramids.find((q) => q.code === code);
      o.mesh.material.color.copy(cssColor(wedgeColorVar(code, p.statics, colorMode)));
      const isSel = selected === code;
      const dim = selected !== null && !isSel;
      o.mesh.material.transparent = dim;
      o.mesh.material.opacity = dim ? 0.5 : 1;
      o.mesh.material.depthWrite = true;
      o.ghost.material.color.copy(cssColor(wedgeColorVar(code, p.statics, colorMode)));
      o.edges.material.color.copy(outline);
      o.edges.material.transparent = dim;
      o.edges.material.opacity = dim ? 0.5 : 1;
      if (o.bolts) o.bolts.material.color.copy(boltColor);
      // strong edges of the selected wedge: prisms (WebGL draws lines one pixel wide)
      if (isSel && !o.thick) {
        o.thick = new THREE.Mesh(triangleGeometry(edgePrisms(o.data.edges, 0.008 * sceneData.D)), new THREE.MeshBasicMaterial({ color: 0xffffff }));
        o.group.add(o.thick);
      }
      if (!isSel && o.thick) {
        o.group.remove(o.thick);
        disposeObject(o.thick);
        o.thick = null;
      }
      if (o.thick) o.thick.material.color.copy(accent);
      o.label.el.classList.toggle('is-selected', isSel);
      o.label.el.style.setProperty('--v3-label-color', `#${cssColor(wedgeColorVar(code, p.statics, colorMode)).getHexString()}`);
    }
    for (const l of labels) if (l.kind === 'bolt') l.el.style.color = `#${boltColor.getHexString()}`;
    requestRender();
  }

  // ---------- camera ----------

  const aspect = () => (size.height > 0 ? size.width / size.height : 1);

  function orthoBase() {
    return 2 * radius;
  }

  function updateProjection() {
    const a = aspect();
    const base = orthoBase();
    ortho.left = (-base * a) / 2;
    ortho.right = (base * a) / 2;
    ortho.top = base / 2;
    ortho.bottom = -base / 2;
    ortho.near = 0.01 * radius;
    ortho.far = 60 * radius;
    ortho.updateProjectionMatrix();
    persp.aspect = a;
    persp.near = 0.01 * radius;
    persp.far = 60 * radius;
    persp.updateProjectionMatrix();
  }

  /** Height of the part of the scene that is visible at the target (in m). */
  function visibleHeight() {
    if (camera === ortho) return orthoBase() / camera.zoom;
    return 2 * camera.position.distanceTo(target) * Math.tan((FOV * Math.PI) / 360);
  }

  function rebuildControls() {
    if (controls) controls.dispose();
    controls = new OrbitControls(camera, canvasEl);
    controls.target.copy(target);
    controls.minDistance = 0.02 * radius;
    controls.maxDistance = 40 * radius;
    // SPEC_ETAPPE2B 16: the controls pan (left button, two fingers) and zoom (wheel, to the pointer). They could turn only about the centre
    // of the screen, so the rotation is done here (turnCamera), with the right button, Shift + left button or one finger.
    controls.enableRotate = false;
    controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: null };
    controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.zoomToCursor = true;
    controls.enableDamping = true;
    controls.dampingFactor = DAMPING;
    controls.minPolarAngle = 0;
    controls.maxPolarAngle = Math.PI / 2;
    controls.addEventListener('change', () => {
      target.copy(controls.target);
      requestRender();
    });
    controls.update();
  }

  function stopTurn() {
    turn.azimuth = 0;
    turn.polar = 0;
  }

  /**
   * One step of the rotation about the pivot (SPEC_ETAPPE2B 16 point 4). A fixed view may have another "up" (axis view, plan) or lie below the
   * horizontal (steep axis, shaft): with the first step +z is up again and the camera is between the limits of the turntable.
   */
  function turnStep() {
    if (Math.abs(turn.azimuth) < TURN_END && Math.abs(turn.polar) < TURN_END) {
      stopTurn();
      return;
    }
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const next = turnCamera({ position: camera.position.toArray(), dir: [-e[8], -e[9], -e[10]], up: [e[4], e[5], e[6]] }, pivot.toArray(), turn.azimuth * DAMPING, turn.polar * DAMPING);
    turn.azimuth *= 1 - DAMPING;
    turn.polar *= 1 - DAMPING;
    const dir = v3(next.dir);
    camera.position.fromArray(next.position);
    // the target of the controls stays on the axis of the view, at the depth of the middle of the tube: the picture does not depend on it
    const depth = v3(sceneData.center).sub(camera.position).dot(dir);
    let distance = camera.position.distanceTo(target);
    if (camera === ortho) {
      camera.position.addScaledVector(dir, depth - 4 * radius); // parallel projection: only the clipping planes notice this
      distance = 4 * radius;
    } else if (depth > controls.minDistance && depth < controls.maxDistance) distance = depth;
    target.copy(camera.position).addScaledVector(dir, distance);
    const otherUp = camera.up.x !== 0 || camera.up.y !== 0 || camera.up.z !== 1;
    camera.up.set(0, 0, 1);
    if (otherUp) rebuildControls(); // OrbitControls takes the axis from camera.up when it is created
    else controls.target.copy(target);
    camera.lookAt(target);
    requestRender();
  }

  /** Put the camera: looking along `dir` at `tgt`, `up` up on the screen, `height` m visible at the target. */
  function setPose(dir, up, tgt, height) {
    stopTurn();
    target.copy(tgt);
    camera.up.copy(up);
    if (camera === ortho) {
      camera.zoom = orthoBase() / height;
      camera.position.copy(tgt).addScaledVector(dir, -4 * radius);
    } else {
      const dist = height / (2 * Math.tan((FOV * Math.PI) / 360));
      camera.position.copy(tgt).addScaledVector(dir, -dist);
    }
    camera.updateProjectionMatrix();
    camera.lookAt(tgt);
    rebuildControls();
    requestRender();
  }

  /** Height that shows all points of the scene (with the current explosion) seen along `dir` with `up` up, and the distance for perspective. */
  function fitHeight(dir, up) {
    if (!sceneData) return orthoBase();
    const right = new THREE.Vector3().crossVectors(dir, up).normalize();
    const upv = new THREE.Vector3().crossVectors(right, dir).normalize();
    const c = v3(sceneData.center);
    let halfW = 0;
    let halfH = 0;
    const offs = new Map();
    for (const [code, o] of wedgeObjs) offs.set(code, o.group.position);
    const consider = (p, off) => {
      const d = new THREE.Vector3(p[0], p[1], p[2]).sub(c);
      if (off) d.add(off);
      halfW = Math.max(halfW, Math.abs(d.dot(right)));
      halfH = Math.max(halfH, Math.abs(d.dot(upv)));
    };
    for (const p of sceneData.tube.rings[0]) consider(p);
    for (const p of sceneData.tube.rings[1]) consider(p);
    for (const w of sceneData.wedges) for (const tri of w.triangles) for (const p of tri) consider(p, offs.get(w.code));
    for (const b of sceneData.bolts) {
      const off = b.wedge ? offs.get(b.wedge) : null;
      consider(b.a, off);
      consider(b.b, off);
    }
    const a = aspect();
    return Math.max(2 * halfH, (2 * halfW) / a, 0.1) * 1.12;
  }

  /** One of the fixed views, fitted (SPEC_ETAPPE2B 4). */
  function setView(name) {
    if (!sceneData) return;
    const vs = viewSetup(name, sceneData.frame);
    const dir = v3(vs.dir);
    const up = v3(vs.up);
    const height = fitHeight(dir, up);
    setPose(dir, up, v3(sceneData.center), height);
    if (camera === persp) {
      // keep the whole depth in front of the camera: move back by the radius of the scene
      camera.position.addScaledVector(dir, -radius);
      camera.lookAt(target);
      rebuildControls();
    }
    requestRender();
  }

  /** "Fit": the same direction as now, everything visible. */
  function fit() {
    if (!sceneData) return;
    const dir = target.clone().sub(camera.position).normalize();
    const up = camera.up.clone();
    const height = fitHeight(dir, up);
    setPose(dir, up, v3(sceneData.center), height);
    if (camera === persp) {
      camera.position.addScaledVector(dir, -radius);
      camera.lookAt(target);
      rebuildControls();
    }
    requestRender();
  }

  function setProjection(next) {
    if (next === projection) return;
    const height = visibleHeight();
    const dir = target.clone().sub(camera.position).normalize();
    const up = camera.up.clone();
    projection = next;
    camera = next === 'ortho' ? ortho : persp;
    updateProjection();
    setPose(dir, up, target.clone(), height);
  }

  // ---------- drawing ----------

  function requestRender() {
    if (needsRender) return;
    needsRender = true;
    requestAnimationFrame(renderNow);
  }

  const tmp = new THREE.Vector3();
  function renderNow() {
    needsRender = false;
    if (size.width <= 0 || size.height <= 0) return;
    if (controls) controls.update(); // damping of the panning: goes on by itself until the movement has died out
    if (controls && sceneData) turnStep(); // likewise for the rotation
    camera.updateMatrixWorld();
    keyLight.position.copy(camera.position);
    keyLight.target.position.copy(target);
    renderer.render(scene, camera);
    // labels: the projected position of their point (also when the point is hidden behind a body), the same size on the screen
    for (const l of labels) {
      tmp.copy(l.base);
      if (l.group) tmp.add(l.group.position);
      tmp.project(camera);
      const visible = tmp.z > -1 && tmp.z < 1;
      l.el.style.display = visible ? '' : 'none';
      if (visible) l.el.style.transform = `translate(${((tmp.x + 1) / 2) * size.width}px, ${((1 - tmp.y) / 2) * size.height}px) translate(6px, -50%)`;
    }
    // pivot dot
    tmp.copy(pivot).project(camera);
    pivotEl.style.visibility = Math.abs(tmp.x) <= 1 && Math.abs(tmp.y) <= 1 && tmp.z > -1 && tmp.z < 1 ? '' : 'hidden'; // e.g. the middle of the tube outside the picture
    pivotEl.style.transform = `translate(${((tmp.x + 1) / 2) * size.width}px, ${((1 - tmp.y) / 2) * size.height}px) translate(-50%, -50%)`;
    drawAxes();
  }

  /** Axes cross (3.6): E, N, Z and the axis of the tunnel, turning with the camera. */
  function drawAxes() {
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const C = AXES_SIZE / 2;
    const L = 40;
    const placed = []; // label positions so far; a label that would lie on another one is moved down or up
    for (const a of AXES) {
      const vec = a.vec();
      a.g.style.display = vec ? '' : 'none';
      if (!vec) continue;
      const dx = vec[0] * right.x + vec[1] * right.y + vec[2] * right.z;
      const dy = vec[0] * up.x + vec[1] * up.y + vec[2] * up.z;
      const x2 = C + dx * L;
      const y2 = C - dy * L;
      a.line.setAttribute('x1', String(C));
      a.line.setAttribute('y1', String(C));
      a.line.setAttribute('x2', x2.toFixed(1));
      a.line.setAttribute('y2', y2.toFixed(1));
      const l = Math.hypot(dx, dy);
      if (l > 0.12) {
        const ex = dx / l;
        const ey = -dy / l;
        const px = -ey;
        const py = ex;
        a.head.setAttribute('points', `${x2.toFixed(1)},${y2.toFixed(1)} ${(x2 - ex * 10 + px * 4.5).toFixed(1)},${(y2 - ey * 10 + py * 4.5).toFixed(1)} ${(x2 - ex * 10 - px * 4.5).toFixed(1)},${(y2 - ey * 10 - py * 4.5).toFixed(1)}`);
      } else a.head.setAttribute('points', '');
      a.label.textContent = t(a.key);
      const lx = C + dx * (L + 12);
      let ly = C - dy * (L + 12) + 4;
      const halfW = (a.label.textContent.length * 7) / 2 + 2; // about 7 px per character at 12 px
      const hits = (y) => placed.some((q) => Math.abs(q.x - lx) < halfW + q.halfW && Math.abs(q.y - y) < 14);
      for (const shift of [0, 14, -14, 28, -28]) {
        if (!hits(ly + shift)) {
          ly += shift;
          break;
        }
      }
      placed.push({ x: lx, y: ly, halfW });
      a.label.setAttribute('x', lx.toFixed(1));
      a.label.setAttribute('y', ly.toFixed(1));
      a.label.setAttribute('text-anchor', 'middle');
    }
  }

  let lastSize = { width: 0, height: 0 }; // the last usable size: a hidden tab has 0 x 0, the picture of the result document still needs one

  function setSize(width, height) {
    size = { width, height };
    if (width <= 0 || height <= 0) return;
    lastSize = { width, height };
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setSize(width, height);
    updateProjection();
    if (pendingFit && sceneData) {
      pendingFit = false;
      setView('iso');
    }
    requestRender();
  }

  new ResizeObserver((entries) => {
    const r = entries[0].contentRect;
    setSize(r.width, r.height);
  }).observe(canvas);

  // ---------- mouse and fingers (SPEC_ETAPPE2B 16) ----------

  const raycaster = new THREE.Raycaster();
  /** The front hit on one of the objects under the pointer, or undefined. */
  function hitAt(e, objects) {
    const rect = canvasEl.getBoundingClientRect();
    camera.updateMatrixWorld();
    scene.updateMatrixWorld();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
    return raycaster.intersectObjects(objects, false)[0];
  }
  const wedgeMeshes = () => [...wedgeObjs.values()].map((o) => o.mesh);

  const pointers = new Set(); // pressed mouse button or fingers
  let drag = null; // rotation: { id, button, x, y, on }; on: moved by more than a click
  let down = null; // press that may become a click on a wedge
  let menuUntil = 0; // no context menu until this time: it comes after the right button was released, also outside the drawing area

  function endDrag() {
    if (drag && drag.button === 2) menuUntil = performance.now() + 300;
    drag = null;
    pivotEl.classList.remove('is-on');
  }

  // capture phase: before the handler of the controls
  canvasEl.addEventListener('pointerdown', (e) => {
    if (e.isPrimary) pointers.clear(); // the mouse or the first finger: a release that was never reported does not count
    if (pointers.size === 0) {
      // a new press ends the movement that is dying out: rotation and panning
      stopTurn();
      rebuildControls();
    }
    pointers.add(e.pointerId);
    if (pointers.size > 1) { // the second finger: the controls pan and zoom
      endDrag();
      stopTurn();
      down = null;
      return;
    }
    down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    if (!sceneData || !(e.pointerType === 'touch' || e.button === 2 || (e.button === 0 && e.shiftKey))) return;
    // the pivot is chosen once, where the button was pressed
    const wedge = hitAt(e, wedgeMeshes());
    const tube = tubeMesh ? hitAt(e, [tubeMesh]) : null;
    const p = choosePivot({ wedge: wedge ? wedge.point.toArray() : null, tube: tube ? tube.point.toArray() : null, tubeMode, center: sceneData.center });
    pivot.fromArray(p);
    drag = { id: e.pointerId, button: e.button, x: e.clientX, y: e.clientY, on: false };
  }, true);

  canvasEl.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || !sceneData) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < CLICK_PX) return; // still a click
      drag.on = true;
      pivotEl.classList.add('is-on');
    } else {
      const k = (2 * Math.PI * ROTATE_SPEED) / canvasEl.clientHeight;
      turn.azimuth -= k * (e.clientX - drag.x);
      turn.polar -= k * (e.clientY - drag.y);
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    requestRender();
  });

  const release = (e) => {
    pointers.delete(e.pointerId);
    if (drag && e.pointerId === drag.id) endDrag();
  };
  canvasEl.addEventListener('pointerup', (e) => {
    const d = down;
    down = null;
    release(e);
    if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) >= CLICK_PX || !sceneData) return;
    const hit = hitAt(e, wedgeMeshes());
    if (hit && onSelect) onSelect(hit.object.userData.code);
  });
  canvasEl.addEventListener('pointercancel', (e) => {
    down = null;
    release(e);
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  const noMenu = (e) => {
    if (drag || performance.now() < menuUntil) e.preventDefault();
  };
  document.addEventListener('contextmenu', noMenu, true);

  // ---------- full screen ----------

  const canFullscreen = typeof document.fullscreenEnabled === 'boolean' && document.fullscreenEnabled && typeof container.requestFullscreen === 'function';
  const isFullscreen = () => document.fullscreenElement === container;
  document.addEventListener('fullscreenchange', () => renderBar());

  // ---------- tool bar ----------

  const helpTip = createHelpTip();
  const exportButton = createExportButton({ formats: ['png'], onExport: (format) => onExport && onExport(format) });
  const explosionInput = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: '0', class: 'v3-slider', id: 'v3-explosion' });
  explosionInput.addEventListener('input', () => {
    explosion = Number(explosionInput.value);
    applyExplosion();
    requestRender();
  });
  const explosionValue = h('span', { class: 'num v3-explosion-value', text: '' });
  const projSelect = h('select', { class: 'sketch-select', id: 'v3-projection' });
  projSelect.addEventListener('change', () => setProjection(projSelect.value === 'persp' ? 'persp' : 'ortho'));
  const tubeSelect = h('select', { class: 'sketch-select', id: 'v3-tube' });
  tubeSelect.addEventListener('change', () => {
    tubeMode = ['transparent', 'wire', 'off'].includes(tubeSelect.value) ? tubeSelect.value : 'transparent';
    applyAppearance();
  });
  const colorSelect = h('select', { class: 'sketch-select', id: 'v3-color' });
  colorSelect.addEventListener('change', () => {
    const mode = colorSelect.value === 'fs' ? 'fs' : 'code';
    if (onColorMode) onColorMode(mode);
  });
  const viewButtons = VIEWS.map((name) => h('button', { type: 'button', class: 'btn btn-small', 'data-view': name, onClick: () => setView(name) }, [h('span', { 'data-label': '' })]));

  function renderBar() {
    helpTip.setText(t('ui.v3.hint'), t('ui.v3.hintButton'));
    bar.setAttribute('aria-label', t('ui.v3.tools'));
    const names = { axis: 'ui.v3.viewAxis', plan: 'ui.v3.viewPlan', side: 'ui.v3.viewSide', iso: 'ui.v3.viewIso' };
    viewButtons.forEach((b) => { b.querySelector('[data-label]').textContent = t(names[b.dataset.view]); });
    projSelect.replaceChildren(h('option', { value: 'ortho', text: t('ui.v3.ortho') }), h('option', { value: 'persp', text: t('ui.v3.persp') }));
    projSelect.value = projection;
    tubeSelect.replaceChildren(h('option', { value: 'transparent', text: t('ui.v3.tubeTransparent') }), h('option', { value: 'wire', text: t('ui.v3.tubeWire') }), h('option', { value: 'off', text: t('ui.v3.tubeOff') }));
    tubeSelect.value = tubeMode;
    colorSelect.replaceChildren(h('option', { value: 'code', text: t('ui.sk.colorCode') }), h('option', { value: 'fs', text: t('ui.sk.colorFs') }));
    colorSelect.value = colorMode;
    const fullBtn = h('button', { type: 'button', class: 'btn btn-small', 'aria-pressed': String(isFullscreen()), disabled: !canFullscreen, title: canFullscreen ? null : t('ui.sk.fullscreenNone'), onClick: toggleFullscreen }, [
      icon('fullscreen'), h('span', { text: t(isFullscreen() ? 'ui.sk.fullscreenExit' : 'ui.sk.fullscreen') }),
    ]);
    const label = (text, forId, control) => h('label', { class: 'sketch-field', for: forId }, [h('span', { text }), control]);
    bar.replaceChildren(
      ...viewButtons,
      h('button', { type: 'button', class: 'btn btn-small', 'data-action': 'fit', onClick: () => fit() }, [icon('fit'), h('span', { text: t('ui.v3.fit') })]),
      fullBtn,
      helpTip.element,
      label(t('ui.v3.projection'), 'v3-projection', projSelect),
      label(t('ui.v3.tube'), 'v3-tube', tubeSelect),
      h('label', { class: 'sketch-field', for: 'v3-explosion' }, [h('span', { text: t('ui.v3.explosion') }), explosionInput, explosionValue]),
      label(t('ui.sk.color'), 'v3-color', colorSelect),
      exportButton.element,
    );
    exportButton.setTexts({ label: t('ui.export.graphic'), title: t('ui.export.png3d') });
    explosionInput.setAttribute('aria-label', t('ui.v3.explosionValue'));
    canvasEl.setAttribute('aria-label', t('ui.v3.graphic'));
  }

  /**
   * PNG of the current view in double resolution, light on white, with the labels and the axes cross (SPEC_ETAPPE2C 6). The view on the screen
   * stays as it is: the scene is drawn once more with the light colours into the buffer of double size, the labels and the axes are drawn on the
   * picture, and everything is put back at once (all in one go, so that no frame of the screen is drawn in between). Returns a PNG Blob.
   */
  function exportPngDataUrl() {
    const hidden = size.width <= 0 || size.height <= 0; // the tab is not shown (the document is printed from another tab): the last size serves
    if (!sceneData || (hidden && !(lastSize.width > 0))) throw new Error('nothing to export');
    const keepSize = size;
    if (hidden) {
      size = lastSize;
      updateProjection();
    }
    try {
      return exportPngDataUrlSized();
    } finally {
      if (hidden) {
        size = keepSize;
        updateProjection();
      }
    }
  }

  function exportPngDataUrlSized() {
    const W = size.width;
    const H = size.height;
    const S = PNG_SCALE;
    const keepSelected = selected; // no highlight of a chosen wedge in the picture (SPEC_ETAPPE2C 14 point 2)
    selected = null;
    probe.style.colorScheme = 'light'; // the colours of the scene are read through the probe: light now
    colorCache.clear();
    applyAppearance();
    try {
      renderer.setPixelRatio(S);
      renderer.setSize(W, H);
      renderer.setClearColor(0xffffff, 1);
      camera.updateMatrixWorld();
      keyLight.position.copy(camera.position);
      keyLight.target.position.copy(target);
      renderer.render(scene, camera);
      const out = document.createElement('canvas');
      out.width = Math.round(W * S);
      out.height = Math.round(H * S);
      const ctx = out.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(canvasEl, 0, 0, out.width, out.height);
      ctx.scale(S, S);
      drawLabelsOn(ctx, W, H);
      drawAxesOn(ctx, W, H);
      return out.toDataURL('image/png');
    } finally {
      selected = keepSelected;
      probe.style.colorScheme = '';
      colorCache.clear();
      renderer.setClearColor(0x000000, 0);
      renderer.setPixelRatio(window.devicePixelRatio || 1);
      renderer.setSize(W, H);
      applyAppearance();
      requestRender();
    }
  }

  /** The same as a PNG Blob. */
  function exportPng() {
    const url = exportPngDataUrl();
    const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    return new Blob([bytes], { type: 'image/png' });
  }

  /** Free the WebGL context (a view that was made only for a picture of the result document). */
  function dispose() {
    if (controls) controls.dispose();
    document.removeEventListener('contextmenu', noMenu, true);
    renderer.dispose();
    renderer.forceContextLoss();
    clearScene();
  }

  const hexOf = (c) => `#${c.getHexString()}`;

  /** The labels of the wedges and bolts on the picture: box, text, position as on the screen (the light colours are in the cache). */
  function drawLabelsOn(ctx, W, H) {
    const result = resultOf(calc);
    const text = cssColor('--color-text');
    const boltColor = cssColor('--sketch-bolt');
    const v = new THREE.Vector3();
    for (const l of labels) {
      v.copy(l.base);
      if (l.group) v.add(l.group.position);
      v.project(camera);
      if (!(v.z > -1 && v.z < 1)) continue;
      const x = ((v.x + 1) / 2) * W + 6;
      const y = ((1 - v.y) / 2) * H;
      const wedge = l.kind === 'wedge';
      ctx.font = `600 ${wedge ? 12 : 11}px ${'Segoe UI, Roboto, Helvetica, Arial, sans-serif'}`;
      const content = l.el.textContent;
      const w = ctx.measureText(content).width + 8;
      const hgt = 16;
      if (wedge) {
        const code = [...wedgeObjs].find(([, o]) => o.label === l)?.[0];
        const p = code && result ? result.pyramids.find((q) => q.code === code) : null;
        const border = p ? cssColor(wedgeColorVar(code, p.statics, colorMode)) : cssColor('--color-border-strong');
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeStyle = hexOf(border);
        ctx.lineWidth = selected === code ? 3 : 1.5;
        ctx.beginPath();
        ctx.roundRect(x, y - hgt / 2, w, hgt, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = hexOf(text);
      } else {
        ctx.fillStyle = hexOf(boltColor);
      }
      ctx.textBaseline = 'middle';
      ctx.fillText(content, x + 4, y + 0.5);
    }
  }

  /** The axes cross at the bottom left, as on the screen (the geometry is the one of drawAxes()). */
  function drawAxesOn(ctx, W, H) {
    const ox = 8; // --space-2
    const oy = H - 8 - AXES_SIZE;
    const axisColor = hexOf(cssColor('--sketch-axis'));
    const boltColor = hexOf(cssColor('--sketch-bolt'));
    const textColor = hexOf(cssColor('--color-text'));
    const bg = hexOf(cssColor('--sketch-bg'));
    ctx.font = `600 12px Segoe UI, Roboto, Helvetica, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const a of AXES) {
      if (a.g.style.display === 'none') continue;
      const color = a.axis ? boltColor : axisColor;
      const num = (el, name) => Number(el.getAttribute(name));
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ox + num(a.line, 'x1'), oy + num(a.line, 'y1'));
      ctx.lineTo(ox + num(a.line, 'x2'), oy + num(a.line, 'y2'));
      ctx.stroke();
      const pts = (a.head.getAttribute('points') || '').trim();
      if (pts) {
        const xy = pts.split(/\s+/).map((p) => p.split(',').map(Number));
        ctx.fillStyle = color;
        ctx.beginPath();
        xy.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(ox + px, oy + py) : ctx.lineTo(ox + px, oy + py)));
        ctx.closePath();
        ctx.fill();
      }
      const lx = ox + num(a.label, 'x');
      const ly = oy + num(a.label, 'y');
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = bg;
      ctx.strokeText(a.label.textContent, lx, ly);
      ctx.fillStyle = a.axis ? boltColor : textColor;
      ctx.fillText(a.label.textContent, lx, ly);
    }
    ctx.textAlign = 'start';
  }

  function toggleFullscreen() {
    if (isFullscreen()) document.exitFullscreen().catch(() => {});
    else if (canFullscreen) container.requestFullscreen().catch(() => {});
  }

  // ---------- start ----------

  updateProjection();
  rebuildControls();
  renderBar();
  drawAxes();

  return {
    /**
     * The current state of the page: model, result of the calculation (null: invalid), wedges switched off, selected wedge and the
     * colour choice. The scene is built again only when the result or the set of wedges changed; the camera stays.
     */
    update(next) {
      model = next.model;
      const nextCalc = next.calc;
      hidden = next.hidden;
      selected = next.selected;
      const changedColor = colorMode !== next.colorMode;
      colorMode = next.colorMode;
      if (changedColor) colorSelect.value = colorMode;
      const hiddenKey = [...hidden].sort().join(',');
      const result = resultOf(nextCalc);
      if (result !== lastResult || hiddenKey !== lastHiddenKey || nextCalc !== calc) {
        calc = nextCalc;
        lastResult = result;
        lastHiddenKey = hiddenKey;
        rebuild();
        updateProjection();
        if (pendingFit && sceneData && size.width > 0) {
          pendingFit = false;
          setView('iso');
        }
      }
      applyAppearance();
    },
    /** The next scene is shown from Iso, fitted (New, Open, first opening of the tab). */
    requestFit() {
      pendingFit = true; // done with the next scene (update) when the drawing area has a size
    },
    /** Language changed. */
    redraw() {
      renderBar();
      if (!sceneData) empty.textContent = calc ? t('ui.result.invalid') : '';
      updateBoltNote();
      drawAxes();
      requestRender();
    },
    /** Light or dark changed: colours again. */
    refreshColors() {
      applyAppearance();
    },
    /** For the browser check. */
    get state() {
      return {
        projection, tubeMode, explosion, pendingFit, size,
        camera: { position: camera.position.toArray(), up: camera.up.toArray(), zoom: camera.zoom, target: target.toArray() },
        pivot: pivot.toArray(),
        memory: { ...renderer.info.memory },
        wedges: [...wedgeObjs.keys()],
        selected,
        sceneRadius: radius,
        labels: labels.length,
      };
    },
    /**
     * A point (client coordinates) at which a click hits the wedge `code` (the centre of one of its triangles that is not hidden behind
     * another body), or null. For the browser check.
     */
    screenPointOn(code) {
      const o = wedgeObjs.get(code);
      if (!o) return null;
      camera.updateMatrixWorld();
      scene.updateMatrixWorld();
      const rect = canvasEl.getBoundingClientRect();
      const meshes = [...wedgeObjs.values()].map((w) => w.mesh);
      for (const tri of o.data.triangles) {
        const c = new THREE.Vector3((tri[0][0] + tri[1][0] + tri[2][0]) / 3, (tri[0][1] + tri[1][1] + tri[2][1]) / 3, (tri[0][2] + tri[1][2] + tri[2][2]) / 3).add(o.group.position);
        const p = c.clone().project(camera);
        if (p.z < -1 || p.z > 1 || Math.abs(p.x) > 0.95 || Math.abs(p.y) > 0.95) continue;
        raycaster.setFromCamera(new THREE.Vector2(p.x, p.y), camera);
        const hit = raycaster.intersectObjects(meshes, false)[0];
        if (hit && hit.object.userData.code === code) return [rect.left + ((p.x + 1) / 2) * rect.width, rect.top + ((1 - p.y) / 2) * rect.height];
      }
      return null;
    },
    setView,
    fit,
    exportPng,
    exportPngDataUrl,
    dispose,
  };
}
