const LETTERS = [
  { x: 0, d: 'M0 0H54L74 20V48L60 62L76 100H46L35 68H28V100H0ZM28 24V42H46L48 40V26L46 24Z' },
  { x: 84, d: 'M0 100L30 0H60L90 100H62L57 80H33L28 100ZM39 58H51L45 30Z' },
  { x: 182, d: 'M20 0H76V28H36L28 36V64L36 72H76V100H20L0 80V20Z' },
  { x: 266, d: 'M0 0H28V36H48V0H76V100H48V64H28V100H0Z' },
  { x: 350, d: 'M0 100L30 0H60L90 100H62L57 80H33L28 100ZM39 58H51L45 30Z' },
]

export function Wordmark({ height = 20, className = '' }: { height?: number; className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 440 100"
      height={height}
      width={(height * 440) / 100}
      role="img"
      aria-label="Racha"
      className={`shrink-0 ${className}`}
      fill="currentColor"
      fillRule="evenodd"
    >
      {LETTERS.map((letter) => (
        <path key={letter.x} d={letter.d} transform={`translate(${letter.x} 0)`} />
      ))}
    </svg>
  )
}
