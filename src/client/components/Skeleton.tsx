import { Logo } from './Logo'
import { Wordmark } from './Wordmark'

export function Skeleton({ className = '' }: { className?: string }) {
  const shape = /\brounded/.test(className) ? '' : 'rounded-card'
  return <div className={`skeleton ${shape} ${className}`} aria-hidden="true" />
}

function RowSkeleton() {
  return (
    <div className="flex min-h-[72px] items-center gap-3.5 px-5 py-3">
      <Skeleton className="size-11 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-3.5 w-3/5 rounded-full" />
        <Skeleton className="h-3 w-2/5 rounded-full" />
      </div>
      <Skeleton className="h-4 w-16 shrink-0 rounded-full" />
    </div>
  )
}

export function SummarySkeleton() {
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-6" aria-busy="true" aria-label="Carregando">
      <div className="space-y-5">
        <div className="card-hero p-6">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-20 rounded-full" />
            <Skeleton className="h-7 w-24 rounded-full" />
          </div>
          <Skeleton className="mt-4 h-11 w-3/5 rounded-xl" />
          <div className="mt-7 flex gap-3">
            {[0, 1, 2].map((item) => (
              <div key={item} className="flex flex-1 flex-col items-center gap-2">
                <Skeleton className="size-14 rounded-full" />
                <Skeleton className="h-3 w-12 rounded-full" />
              </div>
            ))}
          </div>
          <div className="mt-7 grid grid-cols-2 gap-3">
            <Skeleton className="h-[84px] rounded-control" />
            <Skeleton className="h-[84px] rounded-control" />
          </div>
        </div>
        <div className="card overflow-hidden">
          <Skeleton className="mx-5 mt-5 mb-2 h-5 w-32 rounded-full" />
          <RowSkeleton />
          <RowSkeleton />
        </div>
      </div>
      <div className="card overflow-hidden">
        <Skeleton className="mx-5 mt-5 mb-2 h-5 w-44 rounded-full" />
        {[0, 1, 2, 3].map((item) => (
          <RowSkeleton key={item} />
        ))}
      </div>
    </div>
  )
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="card overflow-hidden" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: rows }, (_, index) => (
        <RowSkeleton key={index} />
      ))}
    </div>
  )
}

function CardSkeleton() {
  return (
    <div className="card space-y-3 p-4">
      <div className="flex items-center gap-3">
        <Skeleton className="size-10 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-3.5 w-3/5 rounded-full" />
          <Skeleton className="h-3 w-2/5 rounded-full" />
        </div>
      </div>
      <Skeleton className="h-2 w-full rounded-full" />
      <div className="flex justify-between">
        <Skeleton className="h-3 w-20 rounded-full" />
        <Skeleton className="h-3 w-14 rounded-full" />
      </div>
    </div>
  )
}

export function ShoppingHomeSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Carregando">
      <Skeleton className="h-[52px] w-full rounded-full" />
      <Skeleton className="mx-auto h-4 w-28 rounded-full" />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
    </div>
  )
}

export function ShoppingEventSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Carregando">
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-20 rounded-full" />
        <Skeleton className="size-12 rounded-full" />
      </div>
      <div className="card space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-5 w-3/5 rounded-full" />
            <Skeleton className="h-3 w-2/5 rounded-full" />
          </div>
          <Skeleton className="h-7 w-12 rounded-full" />
        </div>
        <Skeleton className="h-2 w-full rounded-full" />
        <div className="flex justify-between">
          <Skeleton className="h-3 w-24 rounded-full" />
          <Skeleton className="h-3 w-16 rounded-full" />
        </div>
      </div>
      <Skeleton className="mx-auto h-4 w-24 rounded-full" />
      <CardSkeleton />
      <CardSkeleton />
    </div>
  )
}

export function ShoppingListSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Carregando">
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-20 rounded-full" />
        <Skeleton className="size-12 rounded-full" />
      </div>
      <div className="space-y-2 px-1">
        <div className="flex items-start justify-between gap-3">
          <Skeleton className="h-5 w-2/5 rounded-full" />
          <Skeleton className="h-7 w-12 rounded-full" />
        </div>
        <Skeleton className="h-2 w-full rounded-full" />
        <Skeleton className="h-3 w-1/2 rounded-full" />
      </div>
      <Skeleton className="h-12 w-full rounded-control" />
      <div className="flex gap-2">
        <Skeleton className="h-10 w-28 rounded-full" />
        <Skeleton className="h-10 w-20 rounded-full" />
        <Skeleton className="h-10 w-20 rounded-full" />
      </div>
      <div className="card overflow-hidden">
        <Skeleton className="mx-3 mt-3 mb-1 h-4 w-24 rounded-full" />
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="flex min-h-14 items-center gap-3 px-3 py-2">
            <Skeleton className="size-7 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-3.5 w-1/2 rounded-full" />
              <Skeleton className="h-3 w-1/4 rounded-full" />
            </div>
            <Skeleton className="size-[22px] shrink-0 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function AppSkeleton() {
  return (
    <div className="min-h-dvh lg:pl-64" aria-busy="true" aria-label="Carregando">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col gap-3 bg-surface p-4 lg:flex">
        <div className="mb-3 flex items-center gap-3 px-2 text-ink">
          <Logo size={44} />
          <Wordmark height={20} />
        </div>
        <Skeleton className="h-12 rounded-full" />
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className="h-12 rounded-full" />
        ))}
      </aside>
      <header className="app-header text-ink">
        <div className="mx-auto flex max-w-[1100px] items-center gap-2 px-4 py-2 lg:px-8 lg:py-5">
          <span className="lg:hidden">
            <Logo size={36} />
          </span>
          <div className="flex min-w-0 flex-1 items-center">
            <Wordmark height={16} className="lg:hidden" />
          </div>
          <Skeleton className="size-11 rounded-full" />
          <Skeleton className="size-11 rounded-full" />
          <Skeleton className="size-11 rounded-full" />
        </div>
      </header>
      <main className="mx-auto max-w-[640px] px-4 pt-4 pb-36 md:pt-6 lg:max-w-[1100px] lg:px-8 lg:pb-12">
        <Skeleton className="mb-3 h-[50px] rounded-full lg:hidden" />
        <SummarySkeleton />
      </main>
      <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] lg:hidden">
        <div className="floating-bar mx-auto flex w-fit items-center gap-3 rounded-full bg-raised/92 p-2 ring-1 ring-white/10">
          {[0, 1, 2, 3, 4].map((item) => (
            <div key={item} className="flex size-[52px] items-center justify-center">
              <Skeleton className="size-[52px] rounded-full bg-overlay/60" />
            </div>
          ))}
        </div>
      </nav>
    </div>
  )
}
