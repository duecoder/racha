import { Brush, Check, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { LIMITS } from '../../shared/contract'
import type { Member } from '../../shared/contract'
import { percentOf, toggleBrush } from '../../shared/items'
import type { ItemsSplitResult } from '../../shared/items'
import { formatBRL } from '../../shared/money'
import { Avatar } from './Avatar'
import { MoneyInput } from './MoneyInput'

export type DraftItem = { key: string; name: string; amount: number; memberIds: string[] }

let sequence = 0

export function newItemKey(): string {
  sequence += 1
  return `item-${sequence}`
}

type Props = {
  members: Member[]
  meId: string | null
  items: DraftItem[]
  onItems: (items: DraftItem[]) => void
  serviceFee: number
  onServiceFee: (cents: number) => void
  discount: number
  onDiscount: (cents: number) => void
  result: ItemsSplitResult
  receiptTotal: number | null
}

function PersonChip({ member, active, onToggle, size = 36 }: { member: Member; active: boolean; onToggle: () => void; size?: number }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={member.name}
      onClick={onToggle}
      className={`relative flex w-14 flex-col items-center gap-0.5 rounded-xl py-1 ${active ? '' : 'opacity-40 grayscale'}`}
    >
      <span className={`flex shrink-0 rounded-full leading-none ${active ? 'ring-2 ring-brand' : ''}`}>
        <Avatar name={member.name} src={member.avatar} size={size} />
      </span>
      {active ? (
        <span className="absolute top-0.5 right-1.5 inline-flex size-4 items-center justify-center rounded-full bg-brand text-on-brand">
          <Check size={11} strokeWidth={3.5} />
        </span>
      ) : null}
      <span className="w-full truncate text-center text-[11px] leading-tight text-muted">{member.name.split(' ')[0]}</span>
    </button>
  )
}

export function ItemsSplit({ members, meId, items, onItems, serviceFee, onServiceFee, discount, onDiscount, result, receiptTotal }: Props) {
  const [brushOn, setBrushOn] = useState(false)
  const [brush, setBrush] = useState<string[]>([])
  const everyone = members.map((member) => member.id)

  const update = (key: string, patch: Partial<DraftItem>) => onItems(items.map((item) => (item.key === key ? { ...item, ...patch } : item)))
  const toggleMember = (item: DraftItem, memberId: string) =>
    update(item.key, {
      memberIds: item.memberIds.includes(memberId) ? item.memberIds.filter((id) => id !== memberId) : [...item.memberIds, memberId],
    })
  const add = () => onItems([...items, { key: newItemKey(), name: '', amount: 0, memberIds: everyone }])
  const remove = (key: string) => onItems(items.filter((item) => item.key !== key))
  const toggleBrushPerson = (id: string) => setBrush((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]))

  const itemsTotal = items.reduce((sum, item) => sum + item.amount, 0)
  const shares = result.ok ? result.shares.filter((share) => share.amount > 0) : []
  const emptyKeys = new Set(items.filter((item) => item.memberIds.length === 0).map((item) => item.key))
  const difference = receiptTotal !== null && result.ok ? receiptTotal - result.total : null

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted">
          {items.length} {items.length === 1 ? 'item' : 'itens'} · {formatBRL(itemsTotal)}
        </p>
        <button
          type="button"
          aria-pressed={brushOn}
          onClick={() => setBrushOn((value) => !value)}
          className={`btn min-h-10 px-4 ${brushOn ? 'bg-brand text-on-brand' : 'bg-brand/12 text-brand hover:bg-brand/20'}`}
        >
          <Brush size={16} /> Pincel
        </button>
      </div>

      {brushOn ? (
        <section className="card space-y-2 p-3" aria-label="Modo pincel">
          <p className="text-sm text-muted">Escolha quem entra e toque nos itens para marcar ou desmarcar essas pessoas.</p>
          <div className="flex flex-wrap gap-x-1">
            {members.map((member) => (
              <PersonChip key={member.id} member={member} active={brush.includes(member.id)} onToggle={() => toggleBrushPerson(member.id)} />
            ))}
          </div>
        </section>
      ) : null}

      <ul className="space-y-3">
        {items.map((item, index) => {
          const empty = emptyKeys.has(item.key)
          const border = empty ? 'border-negative' : 'border-line'
          if (brushOn) {
            const assigned = members.filter((member) => item.memberIds.includes(member.id))
            const covered = brush.length > 0 && brush.every((id) => item.memberIds.includes(id))
            return (
              <li key={item.key}>
                <button
                  type="button"
                  disabled={brush.length === 0}
                  onClick={() => update(item.key, { memberIds: toggleBrush(item.memberIds, brush) })}
                  className={`card flex w-full items-center gap-3 border p-3 text-left disabled:opacity-60 ${covered ? 'border-brand bg-brand-soft' : border}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{item.name || `Item ${index + 1}`}</span>
                    <span className="mt-1 flex -space-x-1.5">
                      {empty ? (
                        <span className="text-xs font-semibold text-negative">Ninguém marcado</span>
                      ) : (
                        assigned.slice(0, 8).map((member) => (
                          <span key={member.id} className="rounded-full ring-2 ring-surface">
                            <Avatar name={member.name} src={member.avatar} size={22} />
                          </span>
                        ))
                      )}
                      {assigned.length > 8 ? <span className="pl-2.5 text-xs text-muted">+{assigned.length - 8}</span> : null}
                    </span>
                  </span>
                  <span className="shrink-0 text-[15px] font-semibold">{formatBRL(item.amount)}</span>
                </button>
              </li>
            )
          }
          const previous = items[index - 1]
          return (
            <li key={item.key} className={`card space-y-2 border p-3 ${border}`}>
              <div className="flex items-center gap-2">
                <input
                  aria-label={`Nome do item ${index + 1}`}
                  className={`field min-w-0 flex-1 ${item.name.trim() === '' ? 'border-negative' : ''}`}
                  value={item.name}
                  maxLength={LIMITS.itemNameMax}
                  autoComplete="off"
                  enterKeyHint="next"
                  placeholder="Nome do item"
                  onChange={(event) => update(item.key, { name: event.target.value })}
                />
                <div className="w-28 shrink-0">
                  <MoneyInput label={`Valor do item ${index + 1}`} value={item.amount} onChange={(cents) => update(item.key, { amount: cents })} />
                </div>
                <button type="button" className="icon-btn -mr-1.5 shrink-0 text-muted hover:bg-ink/6" aria-label={`Remover item ${index + 1}`} onClick={() => remove(item.key)}>
                  <X size={18} />
                </button>
              </div>
              <div className="flex flex-wrap gap-x-1">
                {members.map((member) => (
                  <PersonChip key={member.id} member={member} active={item.memberIds.includes(member.id)} onToggle={() => toggleMember(item, member.id)} />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-1 text-sm font-semibold text-brand-text">
                <button type="button" className="min-h-10 px-2" onClick={() => update(item.key, { memberIds: everyone })}>
                  Todos
                </button>
                <button type="button" className="min-h-10 px-2 disabled:opacity-40" disabled={meId === null} onClick={() => meId && update(item.key, { memberIds: [meId] })}>
                  Só eu
                </button>
                <button type="button" className="min-h-10 px-2 disabled:opacity-40" disabled={!previous} onClick={() => previous && update(item.key, { memberIds: previous.memberIds })}>
                  Copiar do anterior
                </button>
                {empty ? <span className="ml-auto text-xs font-semibold text-negative">Marque alguém</span> : null}
              </div>
            </li>
          )
        })}
      </ul>

      {items.length < LIMITS.maxItems ? (
        <button type="button" className="btn-soft w-full" onClick={add}>
          <Plus size={18} /> Adicionar item
        </button>
      ) : null}

      <div className="card space-y-3 p-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label htmlFor="items-service" className="label">
              Taxa de serviço
            </label>
            <MoneyInput id="items-service" label="Taxa de serviço" value={serviceFee} onChange={onServiceFee} />
            <button type="button" className="min-h-10 text-sm font-semibold text-brand-text" onClick={() => onServiceFee(percentOf(itemsTotal, 10))}>
              Usar 10%
            </button>
          </div>
          <div className="min-w-0">
            <label htmlFor="items-discount" className="label">
              Desconto
            </label>
            <MoneyInput id="items-discount" label="Desconto" value={discount} onChange={onDiscount} />
          </div>
        </div>
      </div>

      {shares.length > 0 ? (
        <section className="card p-3" aria-label="Resumo por pessoa">
          <h3 className="mb-1 text-sm font-semibold">Resumo por pessoa</h3>
          <ul className="divide-y divide-line">
            {shares.map((share) => {
              const member = members.find((item) => item.id === share.memberId)
              return (
                <li key={share.memberId} className="flex min-h-11 items-center gap-3">
                  <Avatar name={member?.name ?? ''} src={member?.avatar} size={28} />
                  <span className="min-w-0 flex-1 truncate">{member?.name}</span>
                  <span className="font-semibold">{formatBRL(share.amount)}</span>
                </li>
              )
            })}
          </ul>
          <dl className="mt-2 space-y-0.5 border-t border-line pt-2 text-sm text-muted">
            <div className="flex justify-between">
              <dt>Itens</dt>
              <dd>{formatBRL(itemsTotal)}</dd>
            </div>
            {serviceFee > 0 ? (
              <div className="flex justify-between">
                <dt>Taxa de serviço</dt>
                <dd>+{formatBRL(serviceFee)}</dd>
              </div>
            ) : null}
            {discount > 0 ? (
              <div className="flex justify-between">
                <dt>Desconto</dt>
                <dd>−{formatBRL(discount)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between text-[15px] font-bold text-ink">
              <dt>Total</dt>
              <dd>{result.ok ? formatBRL(result.total) : '—'}</dd>
            </div>
          </dl>
          {difference === null ? null : difference === 0 ? (
            <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-positive">
              <Check size={16} /> Confere com a nota ({formatBRL(receiptTotal ?? 0)})
            </p>
          ) : (
            <p className="mt-2 text-sm font-medium text-negative">
              A nota diz {formatBRL(receiptTotal ?? 0)}: {difference > 0 ? `faltam ${formatBRL(difference)}` : `passou ${formatBRL(-difference)}`}
            </p>
          )}
        </section>
      ) : null}
    </div>
  )
}
