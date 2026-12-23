import type { ReactNode } from 'react';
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
 * The roughness is a filter, not a drawing. Each shape is a clean geometric
 * path that a turbulence filter then frays at the edges, which is what makes
 * a stroke read as ink that soaked into paper rather than as a vector line —
 * and it means the stroke can still be animated as a line, by its dash
 * offset, so it visibly gets drawn.
 */

/** The filters, mounted once. Everything below refers to them by id. */
export function InkDefs() {
  return (
    <svg className="ink-defs" aria-hidden="true" width="0" height="0">
      <defs>
        {/* A brush edge: frayed, and uneven along its length. */}
        <filter id="ink-brush" x="-10%" y="-40%" width="120%" height="180%">
          <feTurbulence type="fractalNoise" baseFrequency="0.03 0.55" numOctaves="2" seed="7" result="grain" />
          <feDisplacementMap in="SourceGraphic" in2="grain" scale="7" xChannelSelector="R" yChannelSelector="G" />
        </filter>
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
 * The circle, drawn in one stroke and left open.
 *
 * An ensō is painted in a single breath and is not corrected afterwards, so
 * it is never quite closed and never quite round. This one starts thick where
 * the brush lands and thins as it lifts — two overlaid strokes of different
 * lengths, because SVG has no way to taper one.
 */
export function Enso({ className }: { className?: string }) {
  const path = 'M 152 38 C 96 10, 30 44, 26 108 C 22 172, 78 206, 132 192 C 186 178, 208 122, 186 76';
  return (
    <svg className={`enso${className ? ` ${className}` : ''}`} viewBox="0 0 232 232" aria-hidden="true">
      <g filter="url(#ink-brush)" fill="none" strokeLinecap="round">
        <path className="enso__body" d={path} pathLength={1} strokeWidth={15} />
        <path className="enso__load" d={path} pathLength={1} strokeWidth={24} />
      </g>
    </svg>
  );
}

/** One horizontal stroke, drawn left to right. Under a heading, or through a wrong answer. */
export function BrushRule({ className }: { className?: string }) {
  return (
    <svg
      className={`brushrule${className ? ` ${className}` : ''}`}
      viewBox="0 0 240 18"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <g filter="url(#ink-brush)" fill="none" strokeLinecap="round">
        <path d="M 6 10 C 60 5, 150 13, 234 8" pathLength={1} strokeWidth={7} />
      </g>
    </svg>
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
