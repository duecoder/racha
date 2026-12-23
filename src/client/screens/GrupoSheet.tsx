import { Archive, ArchiveRestore, Camera, Copy, Crown, Download, Link2, LogOut, Share2, Trash2, UserMinus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { InviteInfo } from '../../shared/contract'
import { copyInvite, shareInvite, useExport } from '../actions'
import { ApiFailure, api } from '../api'
import { Avatar } from '../components/Avatar'
import { Sheet, useSheetClose } from '../components/Sheet'
import { navigate } from '../router'
import { ImageError, toAvatar } from '../image'
import type { AvatarUpload } from '../../shared/contract'
import { useApp } from '../store'
import { useToast } from '../toast'

type Confirm = { kind: 'leave' } | { kind: 'archive' } | { kind: 'remove'; id: string; name: string } | null

function inviteUrl(token: string): string {
  return `${window.location.origin}${window.location.pathname}#/convite/${token}`
}

function dayLabel(iso: string): string {
  const date = new Date(iso)
  const day = date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '')
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${day}, ${time}`
}

export function GrupoSheet({ fallback }: { fallback: string }) {
  const { state, account, refresh } = useApp()
  const toast = useToast()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const exportData = useExport(state?.groupName ?? 'grupo')
  const [name, setName] = useState(state?.groupName ?? '')
  const photoRef = useRef<HTMLInputElement>(null)
  const [invites, setInvites] = useState<InviteInfo[]>([])
  const [fresh, setFresh] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [busy, setBusy] = useState(false)

  const archived = state?.archived === true
  const isOwner = state?.viewer?.isOwner === true
  const canManage = isOwner || account?.isAdmin === true
  const canEditGroup = state?.viewer?.memberId != null || account?.isAdmin === true
  const ownerCount = state?.members.filter((member) => member.owner).length ?? 0
  const meId = state?.viewer?.memberId ?? null

  const loadInvites = useCallback(async () => {
    try {
      setInvites(await api.listInvites())
    } catch {
      setInvites([])
    }
  }, [])

  useEffect(() => {
    if (!archived) void loadInvites()
  }, [archived, loadInvites])

  if (!state) return null

  const run = async (action: () => Promise<unknown>, done?: string): Promise<boolean> => {
    if (busy) return false
    setBusy(true)
    try {
      await action()
      if (done) toast.show(done)
      return true
    } catch (error) {
      toast.show(error instanceof ApiFailure ? error.message : 'Algo deu errado.', { tone: 'error' })
      return false
    } finally {
      setBusy(false)
    }
  }

  const rename = async (event: FormEvent) => {
    event.preventDefault()
    const clean = name.trim()
    if (!clean || clean === state.groupName) return
    if (await run(() => api.renameGroup(clean), 'Nome atualizado')) await refresh()
  }

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return
    let photo: AvatarUpload
    try {
      photo = await toAvatar(file)
    } catch (error) {
      toast.show(error instanceof ImageError ? error.message : 'Não foi possível ler a imagem.', { tone: 'error' })
      return
    }
    if (await run(() => api.setGroupAvatar(photo), 'Foto do grupo atualizada')) await refresh()
  }

  const generate = async () => {
    let token: string | null = null
    const ok = await run(async () => {
      token = (await api.createInvite(label)).token
    })
    if (ok && token) {
      setLabel('')
      setFresh(inviteUrl(token))
      await loadInvites()
    }
  }

  const copyStored = async (id: string) => {
    let url: string | null = null
    const ok = await run(async () => {
      url = inviteUrl(await api.inviteLink(id))
    })
    if (ok && url) await copyInvite(url, toast)
  }

  const revoke = async (id: string) => {
    if (await run(() => api.revokeInvite(id), 'Convite revogado')) {
      setFresh(null)
      await loadInvites()
    }
  }

  const confirmed = async () => {
    const action = confirm
    if (!action) return
    if (action.kind === 'leave') {
      if (await run(() => api.leaveGroup(), 'Você saiu do grupo')) navigate('/')
    } else if (action.kind === 'archive') {
      if (await run(() => (archived ? api.unarchiveGroup() : api.archiveGroup()), archived ? 'Grupo reativado' : 'Grupo arquivado')) await refresh()
    } else if (await run(() => api.removeMember(action.id), `${action.name} saiu do grupo`)) await refresh()
    setConfirm(null)
  }

  const confirmText =
    confirm?.kind === 'leave'
      ? 'Sair do grupo? Só é possível se você não tiver despesas nem saldo.'
      : confirm?.kind === 'archive'
        ? archived
          ? 'Reativar o grupo?'
          : 'Arquivar o grupo? Ele fica somente leitura para todo mundo.'
        : confirm?.kind === 'remove'
          ? `Remover ${confirm.name} do grupo? Só é possível se a pessoa não tiver despesas nem acertos.`
          : ''

  const footer = confirm ? (
    <div className="space-y-3">
      <p className="text-sm font-medium">{confirmText}</p>
      <div className="flex items-center justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => setConfirm(null)} disabled={busy}>
          Cancelar
        </button>
        <button type="button" className="btn bg-negative-solid text-white hover:bg-negative-solid/90" onClick={() => void confirmed()} disabled={busy}>
          Confirmar
        </button>
      </div>
    </div>
  ) : undefined

  const section = 'card space-y-3 p-4'

  return (
    <Sheet title="Gerenciar grupo" onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      <div className="space-y-4">
        {canEditGroup && !archived ? (
          <section className={`${section} flex flex-col items-center`} aria-label="Foto do grupo">
            <Avatar name={state.groupName} src={state.groupAvatar} size={88} />
            <input
              ref={photoRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                void pickPhoto(file)
              }}
            />
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className="btn-soft" disabled={busy} onClick={() => photoRef.current?.click()}>
                <Camera size={18} /> {state.groupAvatar ? 'Trocar foto' : 'Enviar foto'}
              </button>
              {state.groupAvatar ? (
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => void run(() => api.removeGroupAvatar(), 'Foto removida').then((ok) => (ok ? refresh() : undefined))}>
                  <Trash2 size={18} /> Remover
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

        {canEditGroup && !archived ? (
          <form onSubmit={(event) => void rename(event)} className={section}>
            <label htmlFor="group-rename" className="label">
              Nome do grupo
            </label>
            <div className="flex gap-2">
              <input id="group-rename" className="field min-w-0 flex-1" value={name} maxLength={40} enterKeyHint="done" onChange={(event) => setName(event.target.value)} />
              <button type="submit" className="btn-primary shrink-0" disabled={busy || !name.trim() || name.trim() === state.groupName}>
                Salvar
              </button>
            </div>
          </form>
        ) : null}

        {!archived ? (
          <section className={section} aria-label="Convites">
            <div>
              <h3 className="font-semibold">Convite por link</h3>
              <p className="mt-0.5 text-xs text-muted">Qualquer pessoa com o link entra no grupo depois de fazer login. Revogue quando não precisar mais.</p>
            </div>
            {fresh ? (
              <div className="space-y-2 rounded-control bg-bg/60 p-3">
                <p className="text-xs text-muted">Link pronto. Copie ou compartilhe.</p>
                <p className="text-[13px] break-all select-all">{fresh}</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-soft flex-1" onClick={() => void copyInvite(fresh, toast)}>
                    <Copy size={16} /> Copiar
                  </button>
                  {typeof navigator.share === 'function' ? (
                    <button type="button" className="btn-soft flex-1" onClick={() => void shareInvite(fresh, state.groupName, toast)}>
                      <Share2 size={16} /> Compartilhar
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
            <div>
              <label htmlFor="invite-label" className="label">
                Nome do convite (opcional)
              </label>
              <input
                id="invite-label"
                className="field"
                value={label}
                maxLength={30}
                autoComplete="off"
                enterKeyHint="done"
                placeholder="Ex.: Família, Trabalho"
                onChange={(event) => setLabel(event.target.value)}
              />
            </div>
            <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => void generate()}>
              <Link2 size={18} /> Gerar link de convite
            </button>
            {invites.length > 0 ? (
              <ul className="divide-y divide-line">
                {invites.map((invite) => (
                  <li key={invite.id} className="flex min-h-12 items-center gap-3">
                    <span className="min-w-0 flex-1 py-2">
                      <span className="block truncate text-[15px] font-medium">{invite.label ?? 'Convite'}</span>
                      <span className="block text-xs text-muted">Criado em {dayLabel(invite.createdAt)}</span>
                    </span>
                    {invite.copyable ? (
                      <button type="button" className="icon-btn text-brand hover:bg-ink/6" aria-label={`Copiar link de ${invite.label ?? 'convite'}`} disabled={busy} onClick={() => void copyStored(invite.id)}>
                        <Copy size={18} />
                      </button>
                    ) : null}
                    <button type="button" className="btn-ghost px-3 text-sm text-negative" disabled={busy} onClick={() => void revoke(invite.id)}>
                      Revogar
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        <section className={section} aria-label="Pessoas">
          <h3 className="font-semibold">Pessoas ({state.members.length})</h3>
          <ul className="divide-y divide-line">
            {state.members.map((member) => (
              <li key={member.id} className="flex min-h-14 items-center gap-3">
                <Avatar name={member.name} src={member.avatar} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">
                    {member.name}
                    {member.id === meId ? <span className="ml-2 text-xs font-semibold text-brand">você</span> : null}
                  </span>
                  <span className="block text-xs text-muted">
                    {[member.owner ? 'Dono' : null, member.claimed ? null : 'Ainda sem conta'].filter(Boolean).join(' · ') || 'Membro'}
                  </span>
                </span>
                {canManage && !archived && member.claimed && (!member.owner || ownerCount > 1) ? (
                  <button
                    type="button"
                    className={`icon-btn hover:bg-ink/6 ${member.owner ? 'text-brand' : 'text-muted hover:text-brand'}`}
                    aria-label={member.owner ? `Remover ${member.name} como dono` : `Tornar ${member.name} dono`}
                    title={member.owner ? 'Remover como dono' : 'Tornar dono'}
                    disabled={busy}
                    onClick={() => void run(() => (member.owner ? api.removeOwner(member.id) : api.makeOwner(member.id)), member.owner ? `${member.name} deixou de ser dono` : `${member.name} agora é dono`).then((ok) => (ok ? refresh() : undefined))}
                  >
                    <Crown size={18} />
                  </button>
                ) : null}
                {canManage && !archived && !member.owner ? (
                  <button
                    type="button"
                    className="icon-btn text-muted hover:bg-ink/6 hover:text-negative"
                    aria-label={`Remover ${member.name}`}
                    onClick={() => setConfirm({ kind: 'remove', id: member.id, name: member.name })}
                  >
                    <UserMinus size={18} />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>

        <section className={section} aria-label="Dados e grupo">
          <button type="button" className="btn-soft w-full" onClick={() => void exportData()}>
            <Download size={18} /> Baixar dados do grupo (JSON)
          </button>
          {meId && (!isOwner || ownerCount > 1) && !archived ? (
            <button type="button" className="btn-danger w-full" onClick={() => setConfirm({ kind: 'leave' })}>
              <LogOut size={18} /> Sair do grupo
            </button>
          ) : null}
          {canManage ? (
            <button type="button" className={archived ? 'btn-soft w-full' : 'btn-danger w-full'} onClick={() => setConfirm({ kind: 'archive' })}>
              {archived ? <ArchiveRestore size={18} /> : <Archive size={18} />} {archived ? 'Reativar grupo' : 'Arquivar grupo'}
            </button>
          ) : null}
        </section>
      </div>
    </Sheet>
  )
}
