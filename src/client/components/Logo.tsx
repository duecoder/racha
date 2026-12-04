export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width={size} height={size} role="img" aria-label="Racha" className="shrink-0">
      <defs> <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"> <stop offset="0" stopColor="#8672bb"/> <stop offset="1" stopColor="#574684"/> </linearGradient> <clipPath id="a"><polygon points="0,0 64,0 64,10 10,64 0,64"/></clipPath> <clipPath id="b"><polygon points="64,14 64,64 14,64"/></clipPath> </defs> <rect width="64" height="64" rx="15" fill="url(#bg)"/> <g fill="none" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"> <path d="M22.5 48V16h12.5a9 9 0 0 1 0 18H22.5M34 34l10 14" stroke="#fff" clipPath="url(#a)"/> <path d="M22.5 48V16h12.5a9 9 0 0 1 0 18H22.5M34 34l10 14" stroke="#d3c8f5" clipPath="url(#b)"/> </g>
    </svg>
  )
}
