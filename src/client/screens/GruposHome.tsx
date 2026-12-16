import { Archive, ChevronRight, Link2, Plus, Users } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { formatBRL } from '../../shared/money'
import { Avatar } from '../components/Avatar'
import { Layout } from '../components/Layout'
import { ListSkeleton } from '../components/Skeleton'
import { groupPath, navigate, openGlobalSheet } from '../router'
import { useApp } from '../store'
import { useToast } from '../toast'

const TOKEN = /[0-9a-f]{48}/

function InviteField() {
  const toast = useToast()
  const [value, setValue] = useState('')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const token = TOKEN.exec(value.trim().toLowerCase())?.[0]
    if (!token) {
      toast.show('Esse link de convite não parece certo.', { tone: 'error' })
      return
    }
    navigate(`/convite/${token}`)
  }

  return (
    <form onSubmit={submit} className="card space-y-2 p-4">
      <label htmlFor="invite-link" className="label">
        Cole o link do convite
      </label>
      <div className="flex gap-2">
        <input
          id="invite-link"
          className="field min-w-0 flex-1"
          value={value}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder="https://.../#/convite/..."
          onChange={(event) => setValue(event.target.value)}
        />
        <button type="submit" className="btn-primary shrink-0" disabled={!value.trim()}>
          Abrir
        </button>
      </div>
    </form>
  )
}

export function GruposHome() {
  const { groups } = useApp()
  const [pasting, setPasting] = useState(false)

  return (
    <Layout activeTab="groups" global>
      <h2 className="mb-4 text-2xl font-bold lg:hidden">Seus grupos</h2>
      {groups === null ? (
        <ListSkeleton />
      ) : groups.length === 0 ? (
        <div className="card space-y-4 p-6 text-center">
          <span className="mx-auto inline-flex size-14 items-center justify-center rounded-full bg-brand/12 text-brand">
            <Users size={26} />
          </span>
          <div>
            <p className="text-lg font-bold">Você ainda não está em nenhum grupo</p>
            <p className="mt-1 text-sm text-muted">Crie um grupo para dividir as despesas ou entre num grupo com o link de convite.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-primary w-full px-3" onClick={() => openGlobalSheet('/novo')}>
              <Plus size={18} /> Criar grupo
            </button>
            <button type="button" className="btn-soft min-h-12! w-full px-3" onClick={() => setPasting((value) => !value)}>
              <Link2 size={18} /> Usar convite
            </button>
          </div>
        </div>
      ) : (
        <ul className="space-y-3">
          {groups.map((group) => {
            const tone = group.balance > 0 ? 'text-positive' : group.balance < 0 ? 'text-negative' : 'text-muted'
            return (
              <li key={group.id}>
                <button
                  type="button"
                  className="card flex min-h-[84px] w-full items-center gap-3.5 px-5 py-4 text-left hover:bg-ink/4"
                  onClick={() => navigate(groupPath(group.id))}
                >
                  <span className={`inline-flex shrink-0 ${group.archived ? 'opacity-45 grayscale' : ''}`}>
                    {group.avatar ? (
                      <Avatar name={group.name} src={group.avatar} size={48} />
                    ) : (
                      <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-raised text-lg font-bold text-brand">
                        {group.name.trim().charAt(0).toUpperCase() || '?'}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`flex items-center gap-1.5 text-[17px] font-semibold ${group.archived ? 'text-muted' : ''}`}>
                      <span className="truncate">{group.name}</span>
                      {group.archived ? <Archive size={16} className="shrink-0" aria-label="Arquivado" /> : null}
                    </span>
                    <span className="block text-[13px] text-muted">
                      {group.members} {group.members === 1 ? 'pessoa' : 'pessoas'}
                      {group.role === 'owner' ? ' · dono' : ''}
                      {group.archived ? ' · arquivado' : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className={`block text-[15px] font-semibold ${tone} ${group.archived ? 'opacity-60' : ''}`}>
                      {group.balance > 0 ? '+' : group.balance < 0 ? '−' : ''}
                      {formatBRL(Math.abs(group.balance))}
                    </span>
                    <span className="block text-xs text-muted">{group.balance > 0 ? 'te devem' : group.balance < 0 ? 'você deve' : 'em dia'}</span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-muted" />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {groups && groups.length > 0 ? (
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" className="btn-primary w-full px-3" onClick={() => openGlobalSheet('/novo')}>
            <Plus size={18} /> Criar grupo
          </button>
          <button type="button" className="btn-soft min-h-12! w-full px-3" onClick={() => setPasting((value) => !value)}>
            <Link2 size={18} /> Usar convite
          </button>
        </div>
      ) : null}

      {pasting ? (
        <div className="mt-4">
          <InviteField />
        </div>
      ) : null}
    </Layout>
  )
}
