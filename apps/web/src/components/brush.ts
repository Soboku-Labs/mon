/**
 * A brush stroke, as a shape.
 *
 * The first strokes here were SVG lines roughened by a turbulence filter.
 * That gave them a frayed edge, and it gave them the wrong one: the noise is
 * a grid of pixels, so the fraying came out as horizontal scan-lines, and a
 * line that is drawn by animating its dash offset moves at one speed with a
 * hard front. It read as a damaged vector, not as a brush.
 *
 * A real stroke is a *shape*. It is wide where the brush was pressed and
 * narrow where it lifted, and its edges are smooth, because ink is a liquid.
 * So this builds the outline of the stroke from a centre line and a width
 * that changes along it — and returns the centre line too, because the way
 * to draw a filled shape progressively is to reveal it through a fat line
 * that runs down its middle. The shape supplies the taper; the line supplies
 * the motion.
 */

export type Point = [number, number];

export interface Brush {
  /** The stroke itself, closed, to be filled. */
  outline: string;
  /** Its spine, to be stroked as the mask that reveals it. */
  spine: string;
  /** The widest the stroke gets, so the mask can be made wide enough. */
  reach: number;
}

/**
 * Build a stroke from the points it passes through.
 *
 * `width` is asked for the half-width at each point, given how far along the
 * stroke it is (0 at the start, 1 at the end).
 */
export function brush(points: Point[], width: (along: number) => number): Brush {
  const left: Point[] = [];
  const right: Point[] = [];
  let reach = 0;

  points.forEach((point, index) => {
    const before = points[Math.max(0, index - 1)]!;
    const after = points[Math.min(points.length - 1, index + 1)]!;
    // The direction of travel here, and the direction square to it.
    const dx = after[0] - before[0];
    const dy = after[1] - before[1];
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;

    const half = width(index / (points.length - 1));
    reach = Math.max(reach, half * 2);
    left.push([point[0] + nx * half, point[1] + ny * half]);
    right.push([point[0] - nx * half, point[1] - ny * half]);
  });

  // Down one side and back up the other.
  const ring = [...left, ...right.reverse()];
  return { outline: `${smooth(ring)} Z`, spine: smooth(points), reach };
}

/**
 * A path through a list of points with no corners in it.
 *
 * Each point is used as a control point and the curve passes through the
 * midpoints between them, which is smooth at every join whatever the spacing.
 */
export function smooth(points: Point[]): string {
  if (points.length < 3) {
    return points.map(([x, y], index) => `${index ? 'L' : 'M'} ${fix(x)} ${fix(y)}`).join(' ');
  }

  const [startX, startY] = points[0]!;
  let d = `M ${fix(startX)} ${fix(startY)}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const [cx, cy] = points[index]!;
    const [nx, ny] = points[index + 1]!;
    d += ` Q ${fix(cx)} ${fix(cy)}, ${fix((cx + nx) / 2)} ${fix((cy + ny) / 2)}`;
  }
  const [endX, endY] = points[points.length - 1]!;
  return `${d} L ${fix(endX)} ${fix(endY)}`;
}

/** Points along a cubic curve, evenly in its parameter. */
export function cubic(a: Point, b: Point, c: Point, d: Point, count = 24): Point[] {
  return Array.from({ length: count + 1 }, (_, index) => {
    const t = index / count;
    const u = 1 - t;
    return [
      u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
      u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
    ] as Point;
  });
}

/**
 * How a loaded brush behaves: it lands, swells, and runs dry.
 *
 * Fast to full width, held, then a long thinning as the ink gives out —
 * which is the profile of nearly every stroke in the tradition, and the
 * reason a stroke has a beginning and an end rather than two ends.
 */
export function loaded(full: number, tail = 0.12): (along: number) => number {
  return (along) => {
    const land = Math.min(1, along / 0.08);
    const dry = 1 - Math.pow(along, 2.2) * (1 - tail);
    return full * (0.35 + 0.65 * land) * dry;
  };
}

/** A small deterministic generator: the same picture every time, on every device. */
export function seeded(seed: number): () => number {
  let state = (seed * 2654435761) >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

function fix(value: number): string {
  return value.toFixed(1);
}
