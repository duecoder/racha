import type { CategoryId } from './categories'
import type { Anomaly, CfPoint, OpsPoint } from './ops'
import type { ShoppingCategoryId, ShoppingItemState, ShoppingUnit } from './shopping'

export const LEGACY_GROUP_ID = 'praia'

export type Member = { id: string; name: string; avatar?: string; pix?: string; priorityReceiverId?: string; claimed?: true; owner?: true; canEdit?: boolean }

export type Share = { memberId: string; amount: number; weight?: number }

export type Weight = { memberId: string; weight: number }

export type ItemInput = { name: string; amount: number; memberIds: string[] }

export type EntryItem = { id: string; name: string; amount: number; memberIds: string[] }

export type SplitInput =
  | { mode: 'equal'; memberIds: string[] }
  | { mode: 'exact'; shares: Share[] }
  | { mode: 'weights'; weights: Weight[] }
  | { mode: 'items'; items: ItemInput[]; serviceFee: number; discount: number }

export type ExpenseInput = {
  kind: 'expense'
  description: string
  amount: number
  paidBy: string
  date: string
  category?: CategoryId | null
  split: SplitInput
}

export type PaymentInput = {
  kind: 'payment'
  amount: number
  from: string
  to: string
  date: string
}

export type EntryInput = ExpenseInput | PaymentInput

export type ExpenseEntry = {
  id: string
  kind: 'expense'
  description: string
  amount: number
  paidBy: string
  date: string
  splitMode: 'equal' | 'exact' | 'weights' | 'items'
  category?: CategoryId
  shares: Share[]
  items?: EntryItem[]
  serviceFee?: number
  discount?: number
  hasReceipt?: true
  canEdit?: boolean
  createdBy?: string
  createdAt: string
  updatedAt: string
}

export type PaymentEntry = {
  id: string
  kind: 'payment'
  amount: number
  from: string
  to: string
  date: string
  hasReceipt?: true
  canEdit?: boolean
  createdBy?: string
  createdAt: string
  updatedAt: string
}

export type Entry = ExpenseEntry | PaymentEntry

export type MemberBalance = {
  memberId: string
  paid: number
  consumed: number
  net: number
  paidExpenses: number
  consumedExpenses: number
}

export type Transfer = { from: string; to: string; amount: number }

export type GroupState = {
  groupId: string
  groupName: string
  groupAvatar?: string
  archived?: true
  viewer?: { memberId: string | null; isOwner: boolean }
  currency: 'BRL'
  members: Member[]
  entries: Entry[]
  balances: MemberBalance[]
  settlements: Transfer[]
  totalSpent: number
}

export type ApiError = { error: { code: string; message: string } }

export type AvatarUpload = { image: string; full?: string }

export const LIMITS = {
  nameMax: 40,
  inviteLabelMax: 30,
  descriptionMax: 80,
  itemNameMax: 60,
  maxItems: 80,
  amountMin: 1,
  amountMax: 100_000_000,
  weightMax: 10_000,
  maxMembers: 30,
  maxGroupsPerUser: 20,
  groupCreatesPerHour: 5,
  maxActiveInvites: 10,
  maxEntries: 2000,
  shoppingEventsPerGroup: 30,
  shoppingListsPerGroup: 60,
  shoppingItemsPerList: 300,
  shoppingPurchasesPerItem: 50,
  shoppingNotesMax: 200,
  shoppingTextMax: 400,
  bodyMaxBytes: 16 * 1024,
  entryBodyMaxBytes: 128 * 1024,
  pepperMinLength: 16,
  adminKeyMinLength: 32,
  authMaxFailures: 5,
  authLockoutSeconds: 2 * 60 * 60,
  avatarMaxChars: 14_000,
  avatarFullMaxChars: 200_000,
  avatarBodyMaxBytes: 256 * 1024,
  receiptMaxChars: 700_000,
  receiptBodyMaxBytes: 800 * 1024,
  presenceWindowSeconds: 100,
  otpDigits: 6,
  otpTtlSeconds: 10 * 60,
  otpMaxAttempts: 5,
  otpResendSeconds: 30,
  otpEmailPerHour: 5,
  otpClientPerHour: 10,
  emailMax: 254,
  feedbackMin: 3,
  feedbackMax: 2000,
  feedbackPerHour: 3,
  sessionTtlSeconds: 90 * 24 * 60 * 60,
  sessionRenewSeconds: 30 * 24 * 60 * 60,
} as const

export type Account = {
  id: string
  email: string
  name: string
  avatar?: string
  pixKey?: string
  isAdmin: boolean
  googlePhoto: boolean
  googleLinked: boolean
  onboarded: boolean
}

export type OpsTotals = {
  users: number
  groups: number
  people: number
  entries: number
  events: number
  lists: number
  items: number
  purchases: number
  spentCents: number
  billedCents: number
  activeSessions: number
  logins24h: number
  lockedClients: number
}

export type OverviewResponse = {
  range: string
  step: number
  start: number
  end: number
  totals: OpsTotals
  own: {
    points: OpsPoint[]
    statuses: { ok: number; redirect: number; clientError: number; serverError: number }
    routes: { route: string; requests: number; errors: number; avgMs: number; maxMs: number }[]
    since: number | null
  }
  cloudflare: {
    configured: boolean
    error?: string
    points: CfPoint[]
    d1?: { points: { t: number; reads: number; writes: number; rowsRead: number; rowsWritten: number; p50: number; p99: number }[]; sizeBytes: number | null }
  }
  anomalies: Anomaly[]
}

export type AdminUser = {
  id: string
  email: string
  name: string
  createdAt: string
  google: boolean
  admin: boolean
  lastLoginAt: number | null
  avatar?: string
  sessions: number
  entries: number
  groups: { id: string; name: string; role: 'owner' | 'member' }[]
}

export type AdminGroup = {
  id: string
  name: string
  avatar?: string
  archived: boolean
  deleted: boolean
  createdAt: string
  entries: number
  events: number
  lists: number
  members: { id: string; name: string; role: 'owner' | 'member'; email?: string; avatar?: string; claimed: boolean; entries: number }[]
}

export type AdminShoppingList = { id: string; name: string; eventId: string | null; description: string | null; dueDate: string | null; createdAt: string; archived: boolean; deleted: boolean; items: number; bought: number; purchases: number; spentCents: number; billedCents: number }

export type AdminShoppingEvent = { id: string; name: string; location: string | null; startDate: string | null; endDate: string | null; budgetCents: number | null; createdAt: string; archived: boolean; deleted: boolean; lists: AdminShoppingList[] }

export type AdminShoppingGroup = { id: string; name: string; archived: boolean; events: AdminShoppingEvent[]; loose: AdminShoppingList[] }

export type AdminShoppingItem = { id: string; name: string; unit: string; quantityMilli: number | null; optional: boolean; assignees: string[]; purchases: number; spentCents: number }

export type AdminLock = { client: string; failures: number; lockedFor: number }

export type MeResponse = { user: Account | null; googleClientId: string | null }

export type GroupSummary = {
  id: string
  name: string
  currency: 'BRL'
  role: 'owner' | 'member'
  members: number
  balance: number
  archived: boolean
  avatar?: string
}

export type InviteInfo = { id: string; createdAt: string; label?: string; copyable?: true }

export type InviteCreated = InviteInfo & { token: string }

export type InvitePreview = {
  groupName: string
  members: number
  archived: boolean
  memberGroupId: string | null
  unclaimed: { id: string; name: string; avatar?: string }[]
}

export type JoinInput = { memberId: string } | { newName: string }

export type ShoppingEvent = {
  id: string
  name: string
  location?: string
  startDate?: string
  endDate?: string
  budget?: number
  templateKey?: string
  archived: boolean
  createdAt: string
}

export type ShoppingList = {
  id: string
  eventId: string | null
  name: string
  description?: string
  dueDate?: string
  templateKey?: string
  archived: boolean
  createdAt: string
}

export type ShoppingItem = {
  id: string
  listId: string
  name: string
  category: ShoppingCategoryId
  quantity: number | null
  unit: ShoppingUnit
  notes?: string
  optional: boolean
  state: ShoppingItemState
  assigneeIds: string[]
  sortOrder: number
}

export type ShoppingPurchase = {
  id: string
  itemId: string
  memberId: string
  quantity: number | null
  total: number | null
  createdAt: string
  billed: boolean
  canEdit: boolean
}

export type ShoppingState = {
  events: ShoppingEvent[]
  lists: ShoppingList[]
  items: ShoppingItem[]
  purchases: ShoppingPurchase[]
  canManage: boolean
}

export type ShoppingBillInput = { memberIds: string[]; date: string }

export type ShoppingBillResult = { entries: number; amount: number }

export type ShoppingEventInput = { name: string; location?: string | null; startDate?: string | null; endDate?: string | null; budget?: number | null }

export type ShoppingListInput = { name: string; description?: string | null; eventId?: string | null; dueDate?: string | null }

export type ShoppingItemInput = {
  name: string
  category: ShoppingCategoryId
  quantity: number | null
  unit: ShoppingUnit
  notes?: string | null
  optional?: boolean
  state?: ShoppingItemState
}

export type ShoppingPurchaseInput = { quantity: number | null; total: number | null; memberId?: string }
