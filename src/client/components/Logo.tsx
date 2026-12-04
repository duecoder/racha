export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width={size} height={size} role="img" aria-label="Racha" className="shrink-0">
      <defs> <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"> <stop offset="0" stopColor="#9b2fe8"/> <stop offset="1" stopColor="#6a07ab"/> </linearGradient> <clipPath id="top"><rect x="0" y="0" width="64" height="32"/></clipPath> <clipPath id="bot"><rect x="0" y="32" width="64" height="32"/></clipPath> <g id="coin" strokeLinecap="round" strokeLinejoin="round"> <circle cx="32" cy="32" r="20" fill="#ffc83d" stroke="#7a3f00" strokeWidth="3"/> <circle cx="32" cy="32" r="14" fill="none" stroke="#f0a41a" strokeWidth="2.5"/> <path d="M38 26.5c-1.6-4.2-12-4.2-12 1.4 0 5.9 12 3.3 12 8.6 0 5.4-10.6 5.6-12.4 1.2M32 21.5v3.2M32 39.3v3.2" fill="none" stroke="#b86500" strokeWidth="3.2"/> <path d="M16.5 27a16 16 0 0 1 7-9.5" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="3"/> <path d="M12.2 32h39.6" stroke="#7a3f00" strokeWidth="3" strokeLinecap="butt"/> </g> </defs> <rect width="64" height="64" rx="15" fill="url(#bg)"/> <g transform="translate(-4 -1.5)"><g clipPath="url(#top)"><use href="#coin"/></g></g> <g transform="translate(4 1.5)"><g clipPath="url(#bot)"><use href="#coin"/></g></g>
    </svg>
  )
}
