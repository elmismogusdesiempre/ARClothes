const joints = {
  shoulderLeft: [237, 285], shoulderRight: [344, 285],
  waistLeft: [246, 462], waistRight: [337, 462],
  kneeLeft: [251, 611], kneeRight: [333, 612],
  ankleLeft: [240, 713], ankleRight: [345, 713],
  sleeveLeft: [226, 331], sleeveRight: [357, 331],
};
const jointNames = Object.keys(joints);
const shirtBase = ['shoulderLeft', 'shoulderRight', 'waistLeft', 'waistRight'];
const legs = [['waistLeft', 'kneeLeft', 'ankleLeft'], ['waistRight', 'kneeRight', 'ankleRight']];

export const origins = {
  tops: [198, 251],
  pants: [219, 481],
  shoeLeft: [178, 710],
  shoeRight: [325, 710],
};

function classicScript(path) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = path;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error('No se pudo cargar el seguimiento.'));
    };
    document.head.append(script);
  });
}

let detectorReady;
export function loadDetector() {
  detectorReady ??= (async () => {
    if (!window.CV) await classicScript('assets/vendor/cv.js');
    if (!window.AR) await classicScript('assets/vendor/aruco.js');
    if (!window.AR.DICTIONARIES.APRILTAG_16h5) await classicScript('assets/vendor/dictionaries/apriltag_16h5.js');
    return new window.AR.Detector({ dictionaryName: 'APRILTAG_16h5' });
  })().catch((error) => {
    detectorReady = undefined;
    throw error;
  });
  return detectorReady;
}

const mix = (a, b, fraction) => a + (b - a) * fraction;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

export function updateAnchors(detector, frame, anchors, time) {
  for (const marker of detector.detect(frame)) {
    const name = jointNames[marker.id];
    if (!name || marker.hammingDistance > 1) continue;

    const [a, b, c, d] = marker.corners;
    const x = (a.x + b.x + c.x + d.x) / 4;
    const y = (a.y + b.y + c.y + d.y) / 4;
    const side = (distance(a, b) + distance(d, c)) / 2;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const previous = anchors.get(name);
    const smoothing = previous && time - previous.time <= 215 && distance(previous, { x, y }) < side * 3;
    const angleDelta = smoothing ? Math.atan2(Math.sin(angle - previous.angle), Math.cos(angle - previous.angle)) : 0;
    anchors.set(name, smoothing ? {
      x: mix(previous.x, x, .58), y: mix(previous.y, y, .58),
      side: mix(previous.side, side, .58), angle: previous.angle + angleDelta * .58, time,
    } : { x, y, angle, side, time });
  }
  for (const [name, point] of anchors) {
    if (time - point.time > 215) anchors.delete(name);
  }
}

const shirtGrid = [
  [251, [198, 225, 247, 271, 299, 326, 351, 379]],
  [285, [198, 225, 247, 271, 299, 326, 351, 379]],
  [344, [198, 225, 247, 271, 299, 326, 351, 379]],
  [398, [198, 225, 247, 271, 299, 326, 351, 379]],
  [462, [198, 225, 247, 271, 299, 326, 351, 379]],
  [495, [198, 225, 247, 271, 299, 326, 351, 379]],
];
const pantsGrid = [
  [481, [218, 232, 246, 269, 293, 315, 338, 354, 368]],
  [530, [218, 232, 249, 272, 293, 316, 335, 356, 368]],
  [610, [218, 233, 251, 273, 293, 312, 333, 355, 368]],
  [660, [218, 230, 245, 267, 293, 318, 339, 358, 368]],
  [713, [218, 224, 240, 260, 293, 324, 345, 361, 372]],
  [734, [218, 223, 239, 258, 293, 325, 346, 363, 373]],
];

function shirtProjection(anchors) {
  const [shoulderLeft, shoulderRight, waistLeft, waistRight] = shirtBase.map((name) => anchors.get(name));
  function torso(x, y) {
    const v = (y - 285) / 177;
    const leftX = mix(joints.shoulderLeft[0], joints.waistLeft[0], v);
    const u = (x - leftX) / (mix(joints.shoulderRight[0], joints.waistRight[0], v) - leftX);
    return {
      x: mix(mix(shoulderLeft.x, waistLeft.x, v), mix(shoulderRight.x, waistRight.x, v), u),
      y: mix(mix(shoulderLeft.y, waistLeft.y, v), mix(shoulderRight.y, waistRight.y, v), u),
    };
  }
  const sleeves = ['sleeveLeft', 'sleeveRight'].flatMap((name) => {
    const actual = anchors.get(name);
    if (!actual) return [];
    const [x, y] = joints[name];
    const expected = torso(x, y);
    const max = distance(shoulderLeft, shoulderRight) * .38;
    return [{ x, y, dx: clamp(actual.x - expected.x, -max, max), dy: clamp(actual.y - expected.y, -max, max) }];
  });
  return (x, y) => {
    const point = torso(x, y);
    for (const sleeve of sleeves) {
      const influence = Math.max(0, 1 - Math.abs(x - sleeve.x) / 62) *
        Math.max(0, 1 - Math.abs(y - sleeve.y) / 68);
      point.x += sleeve.dx * influence;
      point.y += sleeve.dy * influence;
    }
    return point;
  };
}

function pantsProjection(anchors) {
  const leftHip = anchors.get('waistLeft');
  const rightHip = anchors.get('waistRight');
  const scale = distance(leftHip, rightHip) / 91;
  const hipAngle = Math.atan2(rightHip.y - leftHip.y, rightHip.x - leftHip.x);
  const sideways = { x: Math.cos(hipAngle) * scale, y: Math.sin(hipAngle) * scale };

  function legAt(names, y) {
    const [first, second] = y <= 611 ? [names[0], names[1]] : [names[1], names[2]];
    const from = anchors.get(first);
    const to = anchors.get(second);
    const [srcX, srcY] = joints[first];
    const [endX, endY] = joints[second];
    const v = (y - srcY) / (endY - srcY);
    return { ref: mix(srcX, endX, v), x: mix(from.x, to.x, v), y: mix(from.y, to.y, v) };
  }

  return (x, y) => {
    const [left, right] = legs.map((names) => legAt(names, y));
    const u = clamp((x - left.ref) / (right.ref - left.ref), 0, 1);
    const outside = x - mix(left.ref, right.ref, u);
    return {
      x: mix(left.x, right.x, u) + outside * sideways.x,
      y: mix(left.y, right.y, u) + outside * sideways.y,
    };
  };
}

function drawTriangle(ctx, image, origin, source, target) {
  const [[x0, y0], [x1, y1], [x2, y2]] = source;
  const [a, b, c] = target;
  const determinant = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  const xx = ((b.x - a.x) * (y2 - y0) - (c.x - a.x) * (y1 - y0)) / determinant;
  const yx = ((b.y - a.y) * (y2 - y0) - (c.y - a.y) * (y1 - y0)) / determinant;
  const xy = ((c.x - a.x) * (x1 - x0) - (b.x - a.x) * (x2 - x0)) / determinant;
  const yy = ((c.y - a.y) * (x1 - x0) - (b.y - a.y) * (x2 - x0)) / determinant;
  const center = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
  const area = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y));
  const longestEdge = Math.max(distance(a, b), distance(b, c), distance(c, a));
  if (area < .1 || longestEdge === 0) return;
  // Expand the clip enough to cover antialiasing along each shared edge.
  const padding = Math.min(.32, 2.7 * longestEdge / area);
  ctx.save();
  ctx.beginPath();
  target.forEach((point, index) => {
    const x = point.x + (point.x - center.x) * padding;
    const y = point.y + (point.y - center.y) * padding;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.clip();
  ctx.transform(xx, yx, xy, yy, a.x - xx * x0 - xy * y0, a.y - yx * x0 - yy * y0);
  ctx.drawImage(image, ...origin);
  ctx.restore();
}

function drawMesh(ctx, image, origin, grid, project) {
  if (!image.naturalWidth) return;
  const source = grid.map(([y, xs]) => xs.map((x) => [x, y]));
  const target = source.map((row) => row.map(([x, y]) => project(x, y)));
  for (let row = 1; row < source.length; row++) {
    for (let col = 1; col < source[row].length; col++) {
      const indices = [[row - 1, col - 1], [row - 1, col], [row, col], [row, col - 1]];
      const points = (matrix) => indices.map(([r, c]) => matrix[r][c]);
      const src = points(source);
      const dst = points(target);
      drawTriangle(ctx, image, origin, [src[0], src[1], src[2]], [dst[0], dst[1], dst[2]]);
      drawTriangle(ctx, image, origin, [src[0], src[2], src[3]], [dst[0], dst[2], dst[3]]);
    }
  }
}

function drawShoe(ctx, image, anchor, name, scale) {
  if (!anchor || !image.naturalWidth) return;
  const [x, y] = joints[name];
  const origin = origins[name === 'ankleLeft' ? 'shoeLeft' : 'shoeRight'];
  ctx.save();
  ctx.translate(anchor.x, anchor.y);
  ctx.rotate(clamp(Math.atan2(Math.sin(anchor.angle), Math.cos(anchor.angle)), -.65, .65));
  ctx.scale(scale, scale);
  ctx.drawImage(image, origin[0] - x, origin[1] - y);
  ctx.restore();
}

export function drawLive(ctx, anchors, images) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const has = (names) => names.every((name) => anchors.has(name));
  const top = has(shirtBase);
  const trousers = has(legs.flat());
  const left = anchors.get('ankleLeft');
  const right = anchors.get('ankleRight');

  const shoulders = top ? distance(anchors.get('shoulderLeft'), anchors.get('shoulderRight')) / (joints.shoulderRight[0] - joints.shoulderLeft[0]) : null;
  if (left) drawShoe(ctx, images.shoes[0], left, 'ankleLeft', shoulders ?? left.side / 17);
  if (right) drawShoe(ctx, images.shoes[1], right, 'ankleRight', shoulders ?? right.side / 17);
  if (trousers) drawMesh(ctx, images.pants[0], origins.pants, pantsGrid, pantsProjection(anchors));
  if (top) drawMesh(ctx, images.tops[0], origins.tops, shirtGrid, shirtProjection(anchors));
  return Number(top) + Number(trousers) + Number(Boolean(left && right));
}
