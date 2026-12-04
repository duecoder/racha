export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width={size} height={size} role="img" aria-label="Racha" className="shrink-0">
      <defs> <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"> <stop offset="0" stopColor="#8672bb"/> <stop offset="1" stopColor="#574684"/> </linearGradient> </defs> <rect width="64" height="64" rx="15" fill="url(#bg)"/> <path d="M12 30a20 20 0 0 1 40 0z" fill="#fff" transform="translate(-4 -1.5)"/> <path d="M12 34a20 20 0 0 0 40 0z" fill="#cfc3f5" transform="translate(4 1.5)"/>
    </svg>
  )
}
