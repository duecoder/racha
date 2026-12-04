export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton animate-pulse ${className}`} aria-hidden="true" />
}

export function SummarySkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Carregando">
      <div className="space-y-4">
        <Skeleton className="h-36" />
        <Skeleton className="h-20" />
        <Skeleton className="h-44" />
      </div>
      <Skeleton className="h-96" />
    </div>
  )
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-16" />
      ))}
    </div>
  )
}
