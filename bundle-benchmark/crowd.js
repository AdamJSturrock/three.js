export function buildCrowd(THREE, scene, count = 2048) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.clearGroups();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.05 });
  const parts = Array.from({ length: 6 }, () => {
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    scene.add(m);
    return m;
  });
  const [head, torso, lArm, rArm, lLeg, rLeg] = parts;
  const cHead = new THREE.Color(0xd8d5ce);
  const cLeg = new THREE.Color(0x282c36);
  const cRed = new THREE.Color(0xc62828);
  const cRedArm = new THREE.Color(0xa82020);
  const cBlue = new THREE.Color(0x2456c4);
  const cBlueArm = new THREE.Color(0x1d47a6);
  for (let i = 0; i < count; i++) {
    const red = (i & 3) < 2;
    head.setColorAt(i, cHead);
    torso.setColorAt(i, red ? cRed : cBlue);
    lArm.setColorAt(i, red ? cRedArm : cBlueArm);
    rArm.setColorAt(i, red ? cRedArm : cBlueArm);
    lLeg.setColorAt(i, cLeg);
    rLeg.setColorAt(i, cLeg);
  }
  for (let p = 0; p < 6; p++) {
    if (parts[p].instanceColor) parts[p].instanceColor.needsUpdate = true;
  }

  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';
  const cols = 16;
  const rows = Math.max(1, Math.ceil(count / 4 / cols));
  const span = 68;
  const minD = 13;
  const speed = 1.8;
  const yaws = [-Math.PI / 2, Math.PI / 2, Math.PI, 0];
  const fxs = [-1, 1, 0, 0];
  const fzs = [0, 0, -1, 1];
  const rxs = [0, 0, -1, 1];
  const rzs = [1, -1, 0, 0];

  let px = 0, py = 0, pz = 0, yaw = 0, fx = 0, fz = 0, rx = 0, rz = 0;
  const place = (mesh, i, lx, ly, lz, sx, sy, sz, pitch) => {
    dummy.position.set(px + rx * lx + fx * lz, py + ly, pz + rz * lx + fz * lz);
    dummy.rotation.set(pitch, yaw, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  };

  const update = (seconds) => {
    const t = seconds || 0;
    const shift = t * speed;
    for (let i = 0; i < count; i++) {
      const f = i & 3;
      const idx = i >> 2;
      const col = idx % cols;
      const row = (idx / cols) | 0;
      const across = (col - (cols - 1) * 0.5) * 0.9;
      const base = (row / rows) * span;
      const along = minD + (((base - shift) % span) + span) % span;
      if (f === 0) { px = along; pz = across; }
      else if (f === 1) { px = -along; pz = -across; }
      else if (f === 2) { px = -across; pz = along; }
      else { px = across; pz = -along; }
      yaw = yaws[f];
      fx = fxs[f];
      fz = fzs[f];
      rx = rxs[f];
      rz = rzs[f];
      const phase = t * 6 + f * 0.78539816 + ( idx % 13 ) * 0.12;
      py = Math.abs(Math.sin(phase)) * 0.04;
      const legA = Math.sin(phase) * 0.55;
      const armA = legA * 0.85;
      const cL = Math.cos(legA) * 0.36, sL = Math.sin(legA) * 0.36;
      const cA = Math.cos(armA) * 0.27, sA = Math.sin(armA) * 0.27;
      place(head, i, 0, 1.44, 0, 0.26, 0.32, 0.26, 0);
      place(torso, i, 0, 1.0, 0, 0.38, 0.56, 0.22, 0);
      place(lArm, i, -0.26, 1.24 - cA, sA, 0.13, 0.54, 0.14, -armA);
      place(rArm, i, 0.26, 1.24 - cA, -sA, 0.13, 0.54, 0.14, armA);
      place(lLeg, i, -0.1, 0.72 - cL, -sL, 0.16, 0.72, 0.18, legA);
      place(rLeg, i, 0.1, 0.72 - cL, sL, 0.16, 0.72, 0.18, -legA);
    }
    for (let p = 0; p < 6; p++) parts[p].instanceMatrix.needsUpdate = true;
  };
  update(0);
  return update;
}
