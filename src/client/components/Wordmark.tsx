import { useId } from 'react'

const A = 'M0 100L30 0H60L90 100H62L57 80H33L28 100ZM39 58H51L45 30Z'
const LETTERS = [
  { x: 0, d: 'M13 0V100M13 13H47A21 21 0 0 1 47 55H13M46 52L72 112' },
  { x: 91, d: A, solid: true },
  { x: 191, d: 'M76.2 23.8A37 37 0 1 0 76.2 76.2' },
  { x: 288, d: 'M13 0V100M67 0V100M13 50H67' },
  { x: 378, d: A, solid: true },
]

export function Wordmark({ height = 20, className = '' }: { height?: number; className?: string }) {
  const clip = `${useId()}clip`
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 468 100"
      height={height}
      width={(height * 468) / 100}
      role="img"
      aria-label="Racha"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="26"
    >
      <defs>
        <clipPath id={clip}><rect x="0" y="0" width="468" height="100" /></clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        {LETTERS.map((letter) => (
          <path
            key={letter.x}
            d={letter.d}
            transform={`translate(${letter.x} 0)`}
            {...(letter.solid ? { fill: 'currentColor', fillRule: 'evenodd' as const, stroke: 'none' } : {})}
          />
        ))}
      </g>
    </svg>
  )
}
