import { useEffect, useMemo, useRef } from 'react';

/**
 * The landscape behind the lesson.
 *
 * The first pass at ink and paper put the right objects on the page — a
 * circle, a seal, a slip of paper — and left them on a flat ground. A painting
 * in this tradition is not flat. It is built in distances: a near bank drawn
 * dark and sharp, a far ridge that is barely there, and between them mist,
 * which is simply paper that was left alone. The depth is the picture.
 *
 * So this is that, in four planes behind the content, and each plane moves by
 * a different amount when the pointer does. That difference *is* depth — it is
 * the only cue a flat screen has for it — and it costs one custom property per
 * frame.
 *
 * ## The sun is the progress
 *
 * It starts below the ridge and has cleared it by the end of the sitting. The
 * bar across the top already says the same thing in numbers; this says it in
 * the corner of the eye, which is where somebody who is reading a grammar
 * explanation actually has attention to spare.
 *
 * ## What it must not do
 *
 * Get in the way. Everything here is behind the text, pale, and at the bottom
 * of the screen where the content has usually ended. Nothing loops quickly,
 * nothing crosses the reading column at full strength, and under
 * `prefers-reduced-motion` it is a still picture: the pointer is not followed
 * and nothing drifts.
 */
export function InkScene({
  progress,
  petals = 0,
}: {
  /** How far through the sitting, 0–1. Where the sun stands. */
  progress: number;
  /** How many petals are in the air. None while reading, a few at a pause. */
  petals?: number;
}) {
  const root = useRef<HTMLDivElement>(null);

  /*
   * Follow the pointer, once a frame.
   *
   * Written to the element as two custom properties rather than held in React
   * state: a state update per pointer event would re-render the whole lesson
   * sixty times a second to move a background. The layers read the properties
   * themselves and the compositor does the rest.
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
      // -1 … 1 from the centre of the window.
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

  /*
   * Ink where it is pressed.
   *
   * One listener for every button in the lesson, rather than a handler on
   * each: the buttons are shared components used all over the app, and this
   * is a property of the lesson, not of a button. The press point goes on the
   * button as two properties and a flag is flipped to restart the animation.
   */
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
      // Read layout so the removal is committed before the flag goes back on.
      void target.offsetWidth;
      target.setAttribute('data-inked', '');
    };
    document.addEventListener('pointerdown', onDown, { passive: true });
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);

  const ridges = useMemo(
    () => [
      { d: ridge(11, 0.42, 5), plane: 'far' },
      { d: ridge(23, 0.56, 7), plane: 'mid' },
      { d: ridge(37, 0.74, 9), plane: 'near' },
    ],
    [],
  );

  const drifting = useMemo(
    () =>
      Array.from({ length: petals }, (_, index) => {
        const random = seeded(index * 7 + 3);
        return {
          left: `${Math.round(random() * 100)}%`,
          delay: `${(random() * -14).toFixed(2)}s`,
          duration: `${(11 + random() * 9).toFixed(2)}s`,
          sway: `${Math.round(40 + random() * 90)}px`,
          size: `${Math.round(9 + random() * 9)}px`,
          turn: `${Math.round(random() * 360)}deg`,
        };
      }),
    [petals],
  );

  const clamped = Math.max(0, Math.min(1, progress));

  return (
    <div
      ref={root}
      className="inkscene"
      aria-hidden="true"
      style={{ ['--sun' as string]: clamped }}
    >
      <svg className="inkscene__defs" width="0" height="0">
        <defs>
          {/* Each ridge is darkest at its crest and gone by its foot: the
              foot is where the mist is, and mist is paper. */}
          <linearGradient id="ridge-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="1" />
            <stop offset="0.55" stopColor="currentColor" stopOpacity="0.35" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>

      <div className="inkscene__sun" />

      {ridges.map(({ d, plane }) => (
        <svg
          key={plane}
          className={`inkscene__ridge inkscene__ridge--${plane}`}
          viewBox="0 0 1200 400"
          preserveAspectRatio="none"
        >
          {/*
            * Paper first, then ink. The wash alone is too thin to hide
            * anything, so the sun showed through the hills and read as
            * standing in front of them. A ridge is opaque; it is only its
            * *colour* that is faint.
            */}
          <path className="inkscene__ground" d={d} />
          <path className="inkscene__wash" d={d} fill="url(#ridge-fade)" />
        </svg>
      ))}

      <div className="inkscene__mist inkscene__mist--one" />
      <div className="inkscene__mist inkscene__mist--two" />

      {drifting.map((petal, index) => (
        <span
          key={index}
          className="inkscene__petal"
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

/** A small deterministic generator: the same hills every time, on every device. */
function seeded(seed: number): () => number {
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

/**
 * A ridge line, as one closed path.
 *
 * Peaks and the saddles between them, at uneven intervals, joined by curves
 * that pass through the midpoint of each pair — so the line is smooth at
 * every join and a peak is a rounded shoulder rather than a point. The first
 * version chained quadratic segments with reflected control points, which is
 * shorter to write and produced a row of shark fins: every crest had a cusp,
 * because a reflected control point is only smooth if the two segments either
 * side are the same length, and on purpose these never are.
 *
 * `height` is how far up the frame the crest reaches; nearer ridges are
 * taller, which is half of what makes them near.
 */
function ridge(seed: number, height: number, peaks: number): string {
  const random = seeded(seed);
  const width = 1200;
  const base = 400;
  const step = width / (peaks * 2);

  // Alternating crest and saddle, starting and ending off the frame.
  const points: [number, number][] = [];
  for (let index = -2; index <= peaks * 2 + 2; index += 1) {
    const crest = index % 2 === 0;
    const x = index * step + (random() - 0.5) * step * 0.7;
    const lift = crest ? height * (0.62 + random() * 0.38) : height * (0.18 + random() * 0.3);
    points.push([x, base - lift * base]);
  }

  const mid = (a: [number, number], b: [number, number]): [number, number] => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
  ];

  const start = mid(points[0]!, points[1]!);
  let d = `M ${start[0].toFixed(1)} ${base} L ${start[0].toFixed(1)} ${start[1].toFixed(1)}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const [cx, cy] = points[index]!;
    const [x, y] = mid(points[index]!, points[index + 1]!);
    d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)}, ${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  const end = mid(points[points.length - 2]!, points[points.length - 1]!);
  return `${d} L ${end[0].toFixed(1)} ${base} Z`;
}
