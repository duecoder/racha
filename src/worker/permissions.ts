export type Viewer = { userId: string; memberId: string | null; isAdmin: boolean }

export type EntryOwnership = {
  kind: 'expense' | 'payment'
  created_by_user: string | null
  paid_by: string | null
  from_id: string | null
}

export type MemberOwnership = { user_id: string | null }

export function canEditEntry(row: EntryOwnership, viewer: Viewer): boolean {
  if (viewer.isAdmin) return true
  if (row.created_by_user !== null) return row.created_by_user === viewer.userId
  if (viewer.memberId === null) return false
  return (row.kind === 'expense' ? row.paid_by : row.from_id) === viewer.memberId
}

export type PurchaseOwnership = { created_by_user: string | null; member_id: string }

export function canEditPurchase(row: PurchaseOwnership, viewer: Viewer, isOwner: boolean): boolean {
  if (viewer.isAdmin || isOwner) return true
  if (row.created_by_user !== null) return row.created_by_user === viewer.userId
  return viewer.memberId !== null && row.member_id === viewer.memberId
}

export function canEditMember(row: MemberOwnership, viewer: Viewer): boolean {
  return viewer.isAdmin || (row.user_id !== null && row.user_id === viewer.userId)
}

export function parseAdminEmails(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email !== ''),
  )
}
