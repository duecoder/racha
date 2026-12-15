export type Member = { id: string; name: string; avatar?: string; priorityReceiverId?: string; claimed?: true; canEdit?: boolean }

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
  shares: Share[]
  items?: EntryItem[]
  serviceFee?: number
  discount?: number
  hasReceipt?: true
  canEdit?: boolean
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
  canEdit?: boolean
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
  groupName: string
  currency: 'BRL'
  members: Member[]
  entries: Entry[]
  balances: MemberBalance[]
  settlements: Transfer[]
  totalSpent: number
}

export type ApiError = { error: { code: string; message: string } }

export const LIMITS = {
  nameMax: 40,
  descriptionMax: 80,
  itemNameMax: 60,
  maxItems: 80,
  amountMin: 1,
  amountMax: 100_000_000,
  weightMax: 10_000,
  maxMembers: 30,
  maxEntries: 2000,
  bodyMaxBytes: 16 * 1024,
  entryBodyMaxBytes: 128 * 1024,
  pepperMinLength: 16,
  adminKeyMinLength: 32,
  authMaxFailures: 5,
  authLockoutSeconds: 2 * 60 * 60,
  avatarMaxChars: 14_000,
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
  sessionTtlSeconds: 90 * 24 * 60 * 60,
  sessionRenewSeconds: 30 * 24 * 60 * 60,
} as const

export type Account = {
  id: string
  email: string
  name: string
  avatar?: string
  isAdmin: boolean
  memberId: string | null
  googlePhoto: boolean
}

export type MeResponse = { user: Account | null; googleClientId: string | null }
