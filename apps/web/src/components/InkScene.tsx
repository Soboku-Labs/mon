import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { LanguageCode } from '@language-srs/core';
import { Stroke } from './Ink';
import { brush, cubic, loaded, seeded, smooth, type Point } from './brush';

/**
 * The handscroll behind the lesson.
 *
 * A handscroll is a painting several metres long that is never seen all at
 * once. It is unrolled from the right a forearm's length at a time, so the
 * viewer travels through it — past a village, along a river, up to a temple —
 * and the painting has a beginning, a middle and an end in a way that a
 * picture in a frame does not. It is the nearest thing the tradition has to
 * film, and it is the right shape for a lesson, which is also something a
 * person moves through.
 *
 * So the landscape here is three screens wide, and where you stand in it is
 * how far through the sitting you are. Each step moves you on a little. The
 * far hills pass slowly and the near bank quickly, which is all that distance
 * is.
 *
 * ## Four countries, not one
 *
 * The first version of this was Chinese mountains behind all four languages,
 * and a learner of Vietnamese was shown Huangshan. Ink painting is shared
 * across the region; its *subjects* are not. So each language has its own
 * country to travel through, built from what that country's painters
 * actually painted:
 *
 * - Mandarin: stone spires in mist, a pagoda, plum blossom.
 * - Japanese: one great cone over still water, a gate standing in it, cherry.
 * - Korean: ridge behind ridge of soft old mountains, a pavilion, ginkgo.
 * - Vietnamese: limestone islands out of a bay, a junk under sail, lotus.
 *
 * ## What it must not do
 *
 * Get in the way. Everything is pale, low on the screen, and behind the
 * sheets the work is written on. Under `prefers-reduced-motion` it is a still
 * picture: the pointer is not followed, nothing drifts, and moving through
 * the lesson changes the view without animating the change.
 */

type Flora = 'plum' | 'sakura' | 'ginkgo' | 'lotus';

interface Country {
  far: string;
  mid: string;
  near: string;
  /** Painted on the far plane, over the ridge. Japan's mountain. */
  beyond?: ReactNode;
  /** What stands in the middle distance: buildings, trees, boats. */
  stage: ReactNode;
  water: boolean;
  flora: Flora;
}

/** The scroll's own coordinates. Three screens wide, however wide a screen is. */
const WIDTH = 3600;
const HEIGHT = 400;
/** Where things stand. The near bank rises just above it and hides their feet. */
const GROUND = 366;

export function InkScene({
  code,
  progress,
  petals = 0,
}: {
  code: LanguageCode;
  /** How far through the sitting, 0–1. Where on the scroll you are standing. */
  progress: number;
  /** How much is in the air. None while reading, a little at a pause. */
  petals?: number;
}) {
  const root = useRef<HTMLDivElement>(null);

  /*
   * Follow the pointer, once a frame.
   *
   * Written to the element as two custom properties rather than held in React
   * state: a state update per pointer event would re-render the whole lesson
   * sixty times a second to move a background.
   */
  useEffect(() => {
    const element = root.current;
    if (!element) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    let frame = 0;
    let x = 0;
    let y = 0;

    const apply = () => {
      frame = 0;
      element.style.setProperty('--px', x.toFixed(3));
      element.style.setProperty('--py', y.toFixed(3));
    };
    const onMove = (event: PointerEvent) => {
      x = (event.clientX / window.innerWidth) * 2 - 1;
      y = (event.clientY / window.innerHeight) * 2 - 1;
      if (!frame) frame = requestAnimationFrame(apply);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  /* Ink where it is pressed: one listener for every button in the lesson. */
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
        '.ink .button, .ink .exam__option',
      );
      if (!target) return;
      const box = target.getBoundingClientRect();
      target.style.setProperty('--ix', `${event.clientX - box.left}px`);
      target.style.setProperty('--iy', `${event.clientY - box.top}px`);
      target.removeAttribute('data-inked');
      void target.offsetWidth;
      target.setAttribute('data-inked', '');
    };
    document.addEventListener('pointerdown', onDown, { passive: true });
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);

  const country = useMemo(() => COUNTRIES[code](), [code]);

  const drifting = useMemo(
    () =>
      Array.from({ length: petals }, (_, index) => {
        const random = seeded(index * 7 + 3);
        return {
          left: `${Math.round(random() * 100)}%`,
          delay: `${(random() * -16).toFixed(2)}s`,
          duration: `${(12 + random() * 10).toFixed(2)}s`,
          sway: `${Math.round(50 + random() * 120)}px`,
          size: `${Math.round(9 + random() * 9)}px`,
          turn: `${Math.round(random() * 360)}deg`,
        };
      }),
    [petals],
  );

  const travel = Math.max(0, Math.min(1, progress));

  return (
    <div
      ref={root}
      className={`inkscene inkscene--${code}`}
      aria-hidden="true"
      style={{ ['--travel' as string]: travel }}
    >
      <svg className="inkscene__defs" width="0" height="0">
        <defs>
          {/* Darkest at the crest and gone by the foot: the foot is where the
              mist is, and mist is paper. */}
          <linearGradient id="ridge-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="1" />
            <stop offset="0.6" stopColor="currentColor" stopOpacity="0.4" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>

      <div className="inkscene__sky" />

      {/* Three long strokes of thinned ink for cloud, each laid in one pass. */}
      <div className="inkscene__clouds">
        {CLOUDS.map((cloud, index) => (
          <Stroke
            key={index}
            shape={cloud}
            viewBox="0 0 900 120"
            stretch
            className={`inkscene__cloud inkscene__cloud--${index + 1}`}
          />
        ))}
      </div>

      <div className="inkscene__sun" />

      <svg className="inkscene__birds" viewBox="0 0 200 60">
        {[
          [20, 30, 1],
          [52, 18, 0.8],
          [78, 38, 0.7],
        ].map(([x, y, scale], index) => (
          <path
            key={index}
            className="inkscene__bird"
            style={{ animationDelay: `${index * -0.37}s` }}
            transform={`translate(${x} ${y}) scale(${scale})`}
            d="M -9 0 Q -4.5 -6 0 0 Q 4.5 -6 9 0"
          />
        ))}
      </svg>

      <Plane depth="far">
        <path className="inkscene__ground" d={country.far} />
        <path className="inkscene__wash" d={country.far} fill="url(#ridge-fade)" />
        {country.beyond}
      </Plane>

      <Plane depth="mid">
        <path className="inkscene__ground" d={country.mid} />
        <path className="inkscene__wash" d={country.mid} fill="url(#ridge-fade)" />
      </Plane>

      {country.water ? (
        <div className="inkscene__water">
          <svg viewBox="0 0 1200 60" preserveAspectRatio="none">
            {RIPPLES.map((d, index) => (
              <path key={index} className={`inkscene__ripple inkscene__ripple--${index + 1}`} d={d} />
            ))}
          </svg>
        </div>
      ) : null}

      {/* Not stretched like the hills: a pagoda squashed to fit a short window
          is no longer a pagoda. This plane keeps its proportions. */}
      <div className="inkscene__plane inkscene__plane--stage">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMidYMax meet">
          {country.stage}
        </svg>
      </div>

      <Plane depth="near">
        <path className="inkscene__ground" d={country.near} />
        <path className="inkscene__wash" d={country.near} fill="url(#ridge-fade)" />
      </Plane>

      <div className="inkscene__mist inkscene__mist--one" />
      <div className="inkscene__mist inkscene__mist--two" />

      {drifting.map((petal, index) => (
        <span
          key={index}
          className={`inkscene__petal inkscene__petal--${country.flora}`}
          style={{
            left: petal.left,
            width: petal.size,
            height: petal.size,
            animationDelay: petal.delay,
            animationDuration: petal.duration,
            ['--sway' as string]: petal.sway,
            ['--turn' as string]: petal.turn,
          }}
        />
      ))}
    </div>
  );
}

/** One distance: stretched to fit, wider than the screen, moved by travelling. */
function Plane({ depth, children }: { depth: 'far' | 'mid' | 'near'; children: ReactNode }) {
  return (
    <div className={`inkscene__plane inkscene__plane--${depth}`}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none">
        {children}
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------- the land

/**
 * A ridge: crests and the saddles between them, joined without corners.
 *
 * `saddle` is how far the line drops between crests, as a share of the crest
 * — and it is most of the difference between two countries. Drop almost to
 * the ground and the crests stand apart as spires, which is south China.
 * Drop a little and they run together into long soft backs, which is Korea.
 */
function ridge(
  seed: number,
  height: number,
  crests: number,
  saddle: [number, number] = [0.25, 0.6],
): string {
  const random = seeded(seed);
  const step = WIDTH / (crests * 2);
  const points: Point[] = [];

  for (let index = -2; index <= crests * 2 + 2; index += 1) {
    const crest = index % 2 === 0;
    const x = index * step + (random() - 0.5) * step * 0.7;
    const top = height * (0.6 + random() * 0.4);
    const lift = crest ? top : top * (saddle[0] + random() * (saddle[1] - saddle[0]));
    points.push([x, HEIGHT - lift * HEIGHT]);
  }

  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `M ${first[0].toFixed(1)} ${HEIGHT} L ${smooth(points).slice(2)} L ${last[0].toFixed(1)} ${HEIGHT} Z`;
}

/**
 * Islands: limestone towers standing separately out of water.
 *
 * Not a ridge with deep saddles — the sea is between them, flat, and each
 * one is its own shape: steep-sided, round-topped, leaning a little.
 */
function islands(seed: number, height: number, count: number): string {
  const random = seeded(seed);
  const slot = WIDTH / count;
  let d = '';

  /*
   * One tower: steep on both sides, and the top is a shoulder and a summit
   * rather than a single curve. The first version drew each island as one
   * smooth dome, and a row of identical domes standing in a line is a
   * graveyard. Karst is taller than it is wide and never symmetrical.
   */
  const tower = (x: number, w: number, h: number, lean: number) => {
    const top = HEIGHT - h;
    const shoulder = HEIGHT - h * (0.62 + random() * 0.2);
    /*
     * Mirrored whole, or not at all.
     *
     * The shoulder used to be put on either side of the summit by flipping
     * one offset, which sent the outline back across itself whenever it
     * landed on the left — a tower with a hooked claw at the top. Every
     * offset is flipped together now, so the path always runs one way round.
     */
    const m = random() > 0.5 ? 1 : -1;
    const X = (offset: number) => (x + m * offset + lean).toFixed(1);
    const B = (offset: number) => (x + m * offset).toFixed(1);
    return (
      `M ${B(-w / 2)} ${HEIGHT} ` +
      `C ${B(-w * 0.52)} ${(HEIGHT - h * 0.6).toFixed(1)}, ${X(-w * 0.34)} ${(top + h * 0.06).toFixed(1)}, ${X(-w * 0.1)} ${top.toFixed(1)} ` +
      `C ${X(w * 0.04)} ${(top - h * 0.02).toFixed(1)}, ${X(w * 0.14)} ${(shoulder - h * 0.08).toFixed(1)}, ${X(w * 0.24)} ${shoulder.toFixed(1)} ` +
      `C ${X(w * 0.38)} ${(shoulder + h * 0.1).toFixed(1)}, ${B(w * 0.52)} ${(HEIGHT - h * 0.4).toFixed(1)}, ${B(w / 2)} ${HEIGHT} Z `
    );
  };

  for (let index = 0; index < count; index += 1) {
    const x = index * slot + slot * (0.2 + random() * 0.6);
    const h = HEIGHT * height * (0.42 + random() * 0.58);
    const w = slot * (0.2 + random() * 0.22);
    d += tower(x, w, h, (random() - 0.5) * w * 0.3);
    // Most of them have a smaller one standing against them.
    if (random() > 0.35) {
      const off = (random() > 0.5 ? 1 : -1) * w * (0.55 + random() * 0.3);
      d += tower(x + off, w * (0.5 + random() * 0.3), h * (0.35 + random() * 0.3), 0);
    }
  }
  return d;
}

// ------------------------------------------------------ what stands in it

/**
 * How large things stand, relative to the scroll.
 *
 * At full size a gate filled a third of the height of the window and the
 * landscape became a backdrop for it. These are things seen in the middle
 * distance on a long walk, and should be about as tall as the near bank.
 */
const SCALE = 0.58;

/** A pine: a crooked trunk, and flat-bottomed clouds of needles on its limbs. */
function pine(x: number, scale = 1, flip = false) {
  const size = scale * SCALE;
  // Flat underneath and rounded on top: how a pine's foliage sits on a branch.
  const tuft = (cx: number, cy: number, r: number) =>
    `M ${cx - r} ${cy} Q ${cx - r * 0.9} ${cy - r * 0.62} ${cx - r * 0.3} ${cy - r * 0.58} Q ${cx} ${cy - r * 0.86} ${cx + r * 0.36} ${cy - r * 0.56} Q ${cx + r * 0.96} ${cy - r * 0.5} ${cx + r} ${cy} Z`;
  return (
    <g
      key={`pine-${x}`}
      transform={`translate(${x} ${GROUND}) scale(${flip ? -size : size} ${size})`}
      className="inkscene__thing"
    >
      <path d="M -4 0 C -1 -30, -16 -52, -8 -84 C -4 -100, 6 -112, 4 -132 L 9 -132 C 12 -110, 2 -98, 0 -82 C -6 -54, 8 -30, 6 0 Z" />
      <path d="M -8 -84 C -22 -90, -34 -90, -46 -84 L -46 -80 C -34 -84, -22 -84, -9 -78 Z" />
      <path d="M 2 -100 C 16 -108, 30 -108, 42 -102 L 42 -98 C 30 -102, 16 -102, 3 -94 Z" />
      <path d={tuft(-44, -82, 30)} />
      <path d={tuft(40, -100, 28)} />
      <path d={tuft(6, -130, 34)} />
      <path d={tuft(-14, -112, 20)} />
    </g>
  );
}

/** A pagoda: tiers narrowing upward, each roof lifted at the corners. */
function pagoda(x: number) {
  const tiers = 5;
  const parts: ReactNode[] = [];
  for (let tier = 0; tier < tiers; tier += 1) {
    const w = 132 - tier * 19;
    const y = -36 - tier * 44;
    // The lift at the eave is the whole silhouette.
    parts.push(
      <path
        key={`roof-${tier}`}
        d={`M ${-w / 2 - 14} ${y + 3} Q ${-w / 2 - 4} ${y - 2} ${-w / 2 + 10} ${y - 12} L ${w / 2 - 10} ${y - 12} Q ${w / 2 + 4} ${y - 2} ${w / 2 + 14} ${y + 3} Q 0 ${y - 7} ${-w / 2 - 14} ${y + 3} Z`}
      />,
      <rect key={`body-${tier}`} x={-w * 0.31} y={y - 2} width={w * 0.62} height={tier === 0 ? 38 : 32} />,
    );
  }
  return (
    <g key={`pagoda-${x}`} transform={`translate(${x} ${GROUND}) scale(${SCALE * 1.15})`} className="inkscene__thing">
      {parts}
      <path d={`M -2 ${-36 - tiers * 44 + 30} L 0 ${-36 - tiers * 44 - 22} L 2 ${-36 - tiers * 44 + 30} Z`} />
    </g>
  );
}

/** A torii: two posts, a tie beam, and a lintel that rises at both ends. */
function torii(x: number) {
  return (
    <g key={`torii-${x}`} transform={`translate(${x} ${GROUND + 6}) scale(${SCALE})`} className="inkscene__thing inkscene__thing--gate">
      <path d="M -62 0 L -56 -128 L -46 -128 L -48 0 Z" />
      <path d="M 62 0 L 56 -128 L 46 -128 L 48 0 Z" />
      <rect x="-74" y="-108" width="148" height="10" />
      {/* Higher at the ends than in the middle. Without that it is a goalpost. */}
      <path d="M -98 -150 Q 0 -134 98 -150 L 92 -134 Q 0 -120 -92 -134 Z" />
      <rect x="-5" y="-134" width="10" height="26" />
    </g>
  );
}

/** A pavilion: a deep roof with a long slow curve, on posts, on a platform. */
function pavilion(x: number) {
  return (
    <g key={`pavilion-${x}`} transform={`translate(${x} ${GROUND}) scale(${SCALE})`} className="inkscene__thing">
      {/* Korean eaves curve along their whole length, not only at the tip. */}
      <path d="M -150 -78 Q -96 -84 -70 -118 L 70 -118 Q 96 -84 150 -78 Q 0 -98 -150 -78 Z" />
      <rect x="-72" y="-124" width="144" height="7" />
      {[-84, -30, 30, 84].map((post) => (
        <rect key={post} x={post - 4} y="-84" width="8" height="66" />
      ))}
      <rect x="-104" y="-20" width="208" height="20" />
    </g>
  );
}

/**
 * A junk: a deep hull and two ribbed sails.
 *
 * Riding above the waterline. It was set ten units *below* the ground, where
 * the near bank covered the hull, and what was left was two sails standing
 * in the sea with nothing under them.
 */
function junk(x: number, scale = 1) {
  return (
    <g key={`junk-${x}`} transform={`translate(${x} ${GROUND - 12}) scale(${scale * SCALE})`} className="inkscene__thing inkscene__thing--afloat">
      <path d="M -92 -22 Q -40 -8 30 -10 Q 80 -12 104 -34 L 86 -4 Q 0 14 -70 -2 Z" />
      <path d="M -26 -18 L -24 -150 L -20 -150 L -18 -18 Z" />
      <path d="M 40 -16 L 42 -112 L 46 -112 L 46 -16 Z" />
      {/* Battened: the ribs are what make it this sail and not any sail. */}
      <path className="inkscene__sail" d="M -22 -146 Q 34 -130 40 -84 Q 36 -44 -20 -30 Q -8 -88 -22 -146 Z" />
      <path className="inkscene__sail" d="M 46 -110 Q 86 -98 90 -64 Q 86 -36 46 -26 Q 56 -68 46 -110 Z" />
      {[-118, -92, -66, -42].map((y) => (
        <path key={y} className="inkscene__batten" d={`M -19 ${y} Q 12 ${y + 6} 36 ${y + 16}`} />
      ))}
    </g>
  );
}

/** Japan's mountain: one cone, alone, with snow on it. */
function cone(x: number) {
  return (
    <g key="cone">
      <path
        className="inkscene__ground"
        d={`M ${x - 620} 400 C ${x - 360} 340, ${x - 150} 150, ${x - 70} 104 L ${x + 70} 104 C ${x + 150} 150, ${x + 360} 340, ${x + 620} 400 Z`}
      />
      <path
        className="inkscene__wash inkscene__wash--cone"
        fill="url(#ridge-fade)"
        d={`M ${x - 620} 400 C ${x - 360} 340, ${x - 150} 150, ${x - 70} 104 L ${x + 70} 104 C ${x + 150} 150, ${x + 360} 340, ${x + 620} 400 Z`}
      />
      <path
        className="inkscene__snow"
        d={`M ${x - 112} 136 L ${x - 70} 104 L ${x + 70} 104 L ${x + 112} 136 L ${x + 72} 124 L ${x + 40} 150 L ${x + 6} 128 L ${x - 30} 154 L ${x - 68} 126 Z`}
      />
    </g>
  );
}

// -------------------------------------------------------- the four countries

const COUNTRIES: Record<LanguageCode, () => Country> = {
  // Stone spires standing apart in mist, and a pagoda late in the journey.
  zh: () => ({
    far: ridge(11, 0.78, 15, [0.08, 0.3]),
    mid: ridge(23, 0.56, 19, [0.1, 0.36]),
    near: ridge(37, 0.13, 12, [0.4, 0.8]),
    stage: [pine(520, 1.1), pine(1500, 0.9, true), pagoda(2480), pine(2760, 1), pine(3320, 1.2, true)],
    water: false,
    flora: 'plum',
  }),
  // Low hills, still water, a gate standing in it, and the mountain.
  ja: () => ({
    far: ridge(41, 0.2, 7, [0.5, 0.9]),
    beyond: cone(2050),
    mid: ridge(53, 0.24, 10, [0.45, 0.85]),
    near: ridge(67, 0.085, 9, [0.3, 0.8]),
    stage: [pine(380, 1), torii(1180), pine(1900, 0.9, true), pine(2900, 1.1), pine(3380, 0.9, true)],
    water: true,
    flora: 'sakura',
  }),
  // Old mountains worn round, one behind another, and a pavilion among pines.
  ko: () => ({
    far: ridge(71, 0.6, 9, [0.55, 0.85]),
    mid: ridge(83, 0.46, 13, [0.5, 0.82]),
    near: ridge(97, 0.13, 11, [0.45, 0.85]),
    stage: [pine(460, 1.2), pine(760, 0.9, true), pavilion(2260), pine(2620, 1.1), pine(3300, 1, true)],
    water: false,
    flora: 'ginkgo',
  }),
  // Limestone islands out of a bay, and a junk crossing between them.
  vi: () => ({
    far: islands(101, 0.74, 10),
    mid: islands(113, 0.54, 13),
    near: ridge(127, 0.055, 6, [0.2, 0.7]),
    stage: [junk(1420, 1.15), junk(2860, 0.7)],
    water: true,
    flora: 'lotus',
  }),
};

// ------------------------------------------------------------ sky and water

/** Three long strokes for cloud: wide, thin, and each a different wander. */
const CLOUDS = [
  brush(cubic([10, 70], [240, 20], [520, 108], [890, 52], 40), loaded(13, 0.05)),
  brush(cubic([10, 44], [300, 96], [560, 14], [890, 66], 40), loaded(9, 0.05)),
  brush(cubic([10, 60], [220, 84], [640, 40], [890, 58], 40), loaded(7, 0.05)),
];

/** Lines on the water, each a slightly different length of swell. */
const RIPPLES = [
  'M 0 14 Q 75 8 150 14 T 300 14 T 450 14 T 600 14 T 750 14 T 900 14 T 1050 14 T 1200 14',
  'M 0 32 Q 100 26 200 32 T 400 32 T 600 32 T 800 32 T 1000 32 T 1200 32',
  'M 0 50 Q 60 45 120 50 T 240 50 T 360 50 T 480 50 T 600 50 T 720 50 T 840 50 T 960 50 T 1080 50 T 1200 50',
];
