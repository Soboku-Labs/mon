import { useId, type ReactNode } from 'react';
import { brush, cubic, loaded, type Brush, type Point } from './brush';
import type { LanguageCode } from '@language-srs/core';

/**
 * Ink and paper.
 *
 * The app was calm in the way a blank document is calm: an off-white ground,
 * a black button, grey captions. Nothing about it said which four languages
 * it teaches, and three of them share a thousand-year tradition of exactly
 * this — a brush, a sheet of paper, and a red seal in the corner to say the
 * work is finished.
 *
 * So these are the primitives of that tradition and nothing else: a stroke, a
 * circle, a seal. They are drawn as SVG paths rather than set as images or
 * fonts for the reason the logo is — a path renders the same on every machine,
 * and a glyph renders as an empty box on any machine without the font.
 *
 * A stroke is a shape, not a roughened line: see `brush.ts`. The seal is the
 * one thing that is still frayed by a filter, because a seal is pressed and
 * a pressing is never clean.
 */

/** The filters, mounted once. Everything below refers to them by id. */
export function InkDefs() {
  return (
    <svg className="ink-defs" aria-hidden="true" width="0" height="0">
      <defs>
        {/* A stamped edge: the seal never prints cleanly. */}
        <filter id="ink-seal" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="grain" />
          <feDisplacementMap in="SourceGraphic" in2="grain" scale="1.6" xChannelSelector="R" yChannelSelector="G" result="rough" />
          <feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="1" seed="11" result="wear" />
          {/* Mostly solid, with a few places the ink did not take. The first
              version of this let through so little that the seal was a pink
              smudge with nothing legible on it. */}
          <feColorMatrix in="wear" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 2.05" result="holes" />
          <feComposite in="rough" in2="holes" operator="in" />
        </filter>
      </defs>
    </svg>
  );
}

/**
 * A stroke, laid down.
 *
 * The filled shape of the stroke, shown through a mask that is a fat line
 * running down its spine. Animating that line's dash offset reveals the
 * shape from one end to the other — so the stroke is tapered *and* drawn,
 * which a stroked line on its own can only ever be one of.
 */
export function Stroke({
  shape,
  className,
  viewBox,
  stretch = false,
}: {
  shape: Brush;
  className?: string;
  viewBox: string;
  /** Let it fill a box of any proportion. For rules, not for circles. */
  stretch?: boolean;
}) {
  const id = useId();
  return (
    <svg
      className={`stroke${className ? ` ${className}` : ''}`}
      viewBox={viewBox}
      aria-hidden="true"
      {...(stretch ? { preserveAspectRatio: 'none' } : {})}
    >
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse">
          <path
            className="stroke__reveal"
            d={shape.spine}
            pathLength={1}
            fill="none"
            stroke="#fff"
            strokeWidth={shape.reach * 1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </mask>
      </defs>
      <path className="stroke__ink" d={shape.outline} mask={`url(#${id})`} />
    </svg>
  );
}

/*
 * The circle: one breath, never closed, never quite round.
 *
 * The brush lands at the upper right, heavy, and travels anticlockwise. It
 * is lifted before it gets back to where it started, and by then it has
 * nearly run dry — the gap and the thin tail are the same fact.
 */
const ENSO: Brush = (() => {
  const points: Point[] = [];
  const turns = 0.9;
  for (let index = 0; index <= 72; index += 1) {
    const along = index / 72;
    const angle = -0.36 * Math.PI - along * turns * 2 * Math.PI;
    // A hand does not hold a radius. It drifts out and comes back.
    const radius = 84 + Math.sin(along * Math.PI * 1.6) * 5 - along * 3;
    points.push([116 + Math.cos(angle) * radius, 116 + Math.sin(angle) * radius]);
  }
  return brush(points, loaded(11, 0.16));
})();

export function Enso({ className }: { className?: string }) {
  return <Stroke shape={ENSO} viewBox="0 0 232 232" className={`enso${className ? ` ${className}` : ''}`} />;
}

const RULE: Brush = brush(cubic([6, 11], [70, 4], [160, 15], [234, 8], 28), loaded(4.2, 0.1));

/** One horizontal stroke, laid left to right. */
export function BrushRule({ className }: { className?: string }) {
  return (
    <Stroke
      shape={RULE}
      viewBox="0 0 240 18"
      stretch
      className={`brushrule${className ? ` ${className}` : ''}`}
    />
  );
}

/**
 * The seal.
 *
 * Red, square, slightly off true, and pressed on last. On a painting it says
 * who made it and that it is done; here it says the same things about a
 * chapter. It is the only saturated colour on the screen, which is the entire
 * reason it works — a seal on a page full of colour is just another colour.
 */
export function Seal({
  children,
  size = 'md',
  className,
  label,
}: {
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  /** What it means, for somebody who cannot see it or cannot read it. */
  label?: string;
}) {
  /*
   * A seal is cut in columns, top to bottom — but only for scripts that stand
   * upright in a column. Vietnamese set that way would be lying on its side.
   */
  const latin = typeof children === 'string' && /^[\u0000-\u024F\u1E00-\u1EFF]+$/.test(children);

  return (
    <span
      className={`seal seal--${size}${latin ? ' seal--latin' : ''}${className ? ` ${className}` : ''}`}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {/*
        * One element per character, stacked — not a vertical writing mode.
        *
        * `writing-mode: vertical-rl` is the obvious way to cut a seal in a
        * column, and the browser sized the box for one character and let the
        * other two fall out of the bottom of it. Measured: 25px tall for text
        * that needed 70. A column of blocks is three lines of markup and is
        * the same size everywhere.
        */}
      <span className="seal__face">
        {latin || typeof children !== 'string'
          ? children
          : [...children].map((character, index) => <span key={index}>{character}</span>)}
      </span>
    </span>
  );
}

/*
 * The few words the seals carry, in the language being learned.
 *
 * Kept to phrases that are ordinary and unambiguous — "chapter one", "pass",
 * "again" — because a seal is read at a glance and this is not the place to
 * teach vocabulary by surprise. Each has its meaning as an accessible label.
 */

const NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

/** "Chapter 2", as the language writes it. */
export function chapterSeal(code: LanguageCode, index: number): string {
  if (code === 'zh' || code === 'ja') return `第${NUMERALS[index - 1] ?? index}章`;
  if (code === 'ko') return `제${index}장`;
  return `Chương ${index}`;
}

export function passSeal(code: LanguageCode): string {
  return { zh: '合格', ja: '合格', ko: '합격', vi: 'Đạt' }[code];
}

export function againSeal(code: LanguageCode): string {
  return { zh: '再来', ja: '再度', ko: '다시', vi: 'Lại' }[code];
}

/** Whether a line can be set top to bottom, the way it was first written. */
export function setsVertically(code: LanguageCode, text: string): boolean {
  return (code === 'zh' || code === 'ja') && text.length <= 26;
}
