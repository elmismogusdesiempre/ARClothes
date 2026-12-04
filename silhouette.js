const bodyHeight = 638;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class BackgroundCapture {
  constructor(width, height) {
    this.sum = new Uint16Array(width * height * 4);
    this.previous = null;
    this.frames = 0;
  }

  add(pixels) {
    // A moving frame invalidates a sample, so people can leave and try again.
    if (this.previous) {
      let changed = 0;
      for (let i = 0; i < pixels.length; i += 64) {
        const delta = Math.abs(pixels[i] - this.previous[i]) +
          Math.abs(pixels[i + 1] - this.previous[i + 1]) +
          Math.abs(pixels[i + 2] - this.previous[i + 2]);
        if (delta > 66) changed++;
      }
      if (changed > pixels.length / 64 * .028) return false;
    }
    for (let i = 0; i < pixels.length; i++) this.sum[i] += pixels[i];
    this.previous = pixels;
    this.frames++;
    return true;
  }

  finish() {
    return Uint8ClampedArray.from(this.sum, (value) => value / this.frames);
  }
}

export class SilhouetteTracker {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.foreground = new Uint8Array(width * height);
    this.filtered = new Uint8Array(width * height);
    this.labels = new Int32Array(width * height);
    this.queue = new Int32Array(width * height);
    this.lastPose = new Map();
  }

  setBackground(pixels) {
    this.background = pixels;
    this.lastPose.clear();
  }

  segment(pixels) {
    const { width, foreground, filtered, background } = this;
    let exposure = 0;
    let samples = 0;
    // Estimate small exposure changes from pixels whose color stayed consistent.
    for (let i = 0; i < pixels.length; i += 148) {
      const r = pixels[i] - background[i];
      const g = pixels[i + 1] - background[i + 1];
      const b = pixels[i + 2] - background[i + 2];
      if (Math.abs(g) <= 24 && Math.max(r, g, b) - Math.min(r, g, b) < 14) {
        exposure += (r + g + b) / 3;
        samples++;
      }
    }
    exposure = samples ? clamp(exposure / samples, -22, 22) : 0;
    let area = 0;
    for (let pixel = 0, i = 0; pixel < foreground.length; pixel++, i += 4) {
      const r = pixels[i] - background[i] - exposure;
      const g = pixels[i + 1] - background[i + 1] - exposure;
      const b = pixels[i + 2] - background[i + 2] - exposure;
      const brightness = (r + g + b) / 3;
      const color = Math.max(r, g, b) - Math.min(r, g, b);
      const changed = brightness > 20 || brightness < -28 || color > 23;
      foreground[pixel] = Number(changed);
      area += foreground[pixel];
    }
    if (area > foreground.length * .66) return 'scene-changed';

    filtered.fill(0);
    for (let y = 1; y < this.height - 1; y++) {
      for (let x = 1, k = y * width + 1; x < width - 1; x++, k++) {
        // Eliminate isolated pixels and fill small holes in the contour.
        const count = foreground[k - width - 1] + foreground[k - width] + foreground[k - width + 1] +
          foreground[k - 1] + foreground[k] + foreground[k + 1] +
          foreground[k + width - 1] + foreground[k + width] + foreground[k + width + 1];
        filtered[k] = Number(count >= (foreground[k] ? 3 : 5));
      }
    }
    return 'ok';
  }

  components() {
    const { width, height, filtered, labels, queue } = this;
    labels.fill(0);
    const candidates = [];
    let id = 0;

    for (let start = 0; start < filtered.length; start++) {
      if (!filtered[start] || labels[start]) continue;
      id++;
      let cursor = 0;
      let length = 1;
      let left = width;
      let right = 0;
      let top = height;
      let bottom = 0;
      queue[0] = start;
      labels[start] = id;

      const visit = (neighbor) => {
        if (filtered[neighbor] && !labels[neighbor]) {
          labels[neighbor] = id;
          queue[length++] = neighbor;
        }
      };
      while (cursor < length) {
        const index = queue[cursor++];
        const x = index % width;
        const y = (index - x) / width;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        // Filtering leaves a blank one-pixel border around the frame.
        visit(index - 1);
        visit(index + 1);
        visit(index - width);
        visit(index + width);
      }

      const tall = bottom - top + 1;
      const wide = right - left + 1;
      if (tall >= height * .40 && wide >= tall * .13 && wide <= tall * .88 &&
          length >= tall * wide * .21 && top > 1 && bottom < height - 2 &&
          left > 1 && right < width - 2) {
        candidates.push({ id, left, right, top, bottom, tall, area: length });
      }
    }
    return candidates.sort((a, b) => b.area - a.area);
  }

  runsAt(region, y) {
    y = Math.round(y);
    const row = y * this.width;
    const runs = [];
    let left = -1;
    for (let x = region.left; x <= region.right + 1; x++) {
      if (x <= region.right && this.labels[row + x] === region.id) {
        if (left === -1) left = x;
      } else if (left !== -1) {
        runs.push({ left, right: x - 1, center: (left + x - 1) / 2, width: x - left });
        left = -1;
      }
    }
    return runs;
  }

  spanAt(region, fraction) {
    const y = region.top + fraction * region.tall;
    const spans = [];
    const step = Math.max(1, Math.round(region.tall * .008));
    for (const dy of [-2 * step, -step, 0, step, 2 * step]) {
      const runs = this.runsAt(region, y + dy);
      if (runs.length) {
        const left = runs[0].left;
        const right = runs.at(-1).right;
        spans.push({ left, right, center: (left + right) / 2, width: right - left + 1 });
      }
    }
    return spans.sort((a, b) => a.width - b.width)[Math.floor(spans.length / 2)];
  }

  legPairAt(region, fraction, center) {
    const y = region.top + fraction * region.tall;
    const step = Math.max(1, Math.round(region.tall * .012));
    for (const dy of [0, -step, step, 2 * step, -2 * step, 3 * step, -3 * step]) {
      const row = Math.round(y + dy);
      if (row < region.top || row > region.bottom) continue;
      const runs = this.runsAt(region, row).filter((run) => run.width >= region.tall * .018);
      const left = runs.filter((run) => run.center < center && run.right <= center + region.tall * .035)
        .sort((a, b) => b.width - a.width)[0];
      const right = runs.filter((run) => run.center > center && run.left >= center - region.tall * .035)
        .sort((a, b) => b.width - a.width)[0];
      if (left && right && right.center - left.center >= region.tall * .065) {
        return [{ x: left.center, y: row }, { x: right.center, y: row }];
      }
    }
    return null;
  }

  shoulderY(region, x) {
    let y = Math.round(region.top + region.tall * .142);
    const last = Math.round(region.top + region.tall * .246);
    const column = clamp(Math.round(x), region.left, region.right);
    while (y < last && this.labels[y * this.width + column] !== region.id) y++;
    return clamp(y + region.tall * .021, region.top + region.tall * .169, region.top + region.tall * .221);
  }

  pose(region) {
    const { top, tall } = region;
    const head = this.spanAt(region, .082);
    const shoulders = this.spanAt(region, .205);
    const sleeves = this.spanAt(region, .265);
    const waist = this.spanAt(region, .466);
    if (!head || !shoulders || !waist || !sleeves) return null;
    if (head.width > shoulders.width * .82 || head.width < shoulders.width * .24 ||
        shoulders.width < tall * .14 || shoulders.width > tall * .46 ||
        Math.abs(shoulders.center - head.center) > shoulders.width * .35) return null;

    const shoulderWidth = shoulders.width * .75;
    const torsoCenter = clamp(waist.center, shoulders.center - tall * .08, shoulders.center + tall * .08);
    const waistRuns = this.runsAt(region, top + tall * .466);
    const trunk = waistRuns.find((part) => part.left <= torsoCenter && part.right >= torsoCenter);
    const waistWidth = clamp((trunk?.width ?? waist.width) * .74, shoulderWidth * .65, shoulderWidth * .91);
    const shoulderLeft = shoulders.center - shoulderWidth / 2;
    const shoulderRight = shoulders.center + shoulderWidth / 2;
    const sleeveY = top + tall * .265;
    const waistY = top + tall * .466;
    const anchors = new Map([
      ['shoulderLeft', { x: shoulderLeft, y: this.shoulderY(region, shoulderLeft) }],
      ['shoulderRight', { x: shoulderRight, y: this.shoulderY(region, shoulderRight) }],
      ['sleeveLeft', { x: clamp(sleeves.left + tall * .032, shoulders.center - shoulderWidth, shoulderLeft), y: sleeveY }],
      ['sleeveRight', { x: clamp(sleeves.right - tall * .032, shoulderRight, shoulders.center + shoulderWidth), y: sleeveY }],
      ['waistLeft', { x: torsoCenter - waistWidth / 2, y: waistY }],
      ['waistRight', { x: torsoCenter + waistWidth / 2, y: waistY }],
    ]);

    const knees = this.legPairAt(region, .702, torsoCenter);
    const ankles = this.legPairAt(region, .86, torsoCenter);
    const toes = this.legPairAt(region, .963, torsoCenter);
    if (!ankles) return anchors;
    const scale = tall / bodyHeight;
    for (const [index, side] of ['Left', 'Right'].entries()) {
      const ankle = ankles[index];
      const toe = toes?.[index];
      const restingAngle = index === 0 ? .41 : -.28;
      const angle = toe ? Math.atan2(ankle.x - toe.x, toe.y - ankle.y) - restingAngle : 0;
      anchors.set('ankle' + side, { ...ankle, angle: clamp(angle, -.48, .48), scale });
      if (knees) anchors.set('knee' + side, knees[index]);
    }
    return anchors;
  }

  shirtOutline(region, pose) {
    const shoulderLeft = pose.get('shoulderLeft');
    const shoulderRight = pose.get('shoulderRight');
    const waistLeft = pose.get('waistLeft');
    const waistRight = pose.get('waistRight');
    const middleTop = (shoulderLeft.x + shoulderRight.x) / 2;
    const middleBottom = (waistLeft.x + waistRight.x) / 2;
    const topWidth = shoulderRight.x - shoulderLeft.x;
    const bottomWidth = waistRight.x - waistLeft.x;
    const from = Math.round(region.top + region.tall * .327);
    const to = Math.round(region.top + region.tall * .551);
    const outline = [];

    for (let y = from; y <= to; y += 2) {
      const progress = (y - from) / (to - from);
      const center = middleTop + (middleBottom - middleTop) * progress;
      const radius = (topWidth * (1 - progress) + bottomWidth * progress) * .72;
      const torso = this.runsAt(region, y).find((run) =>
        run.left <= center && run.right >= center && run.width >= radius);
      const left = torso ? Math.max(center - radius, torso.left - 1) : center - radius;
      const right = torso ? Math.min(center + radius, torso.right + 1) : center + radius;
      outline.push({ y, left, right });
    }
    return outline;
  }

  track(pixels, mask) {
    const status = this.segment(pixels);
    if (status === 'ok') {
      for (const region of this.components()) {
        const pose = this.pose(region);
        if (!pose) continue;
        for (const [name, point] of pose) {
          const last = this.lastPose.get(name);
          if (last && Math.hypot(last.x - point.x, last.y - point.y) < region.tall * .14) {
            point.x = last.x * .35 + point.x * .65;
            point.y = last.y * .35 + point.y * .65;
            if (point.angle !== undefined) point.angle = last.angle * .45 + point.angle * .55;
          }
        }
        this.lastPose = pose;

        const { width, labels } = this;
        for (let i = 0; i < labels.length; i++) {
          // A tiny fringe softens aliased outlines at the processing resolution.
          mask[i * 4 + 3] = labels[i] === region.id ? 255 :
            labels[i - 1] === region.id || labels[i + 1] === region.id ||
            labels[i - width] === region.id || labels[i + width] === region.id ? 100 : 0;
        }
        return { status: 'person', anchors: pose, shirtOutline: this.shirtOutline(region, pose) };
      }
    }
    this.lastPose.clear();
    return { status: status === 'ok' ? 'looking' : status, anchors: this.lastPose };
  }
}
