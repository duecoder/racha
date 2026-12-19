import { CATEGORY_IDS } from '../shared/categories'
import { z } from 'zod'
import { LIMITS } from '../shared/contract'

const id = z.string().min(1).max(64)

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'data no formato AAAA-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
  }, 'data inexistente')

const cents = z.number().int()

export const memberSchema = z.object({ name: z.string() })

export const avatarSchema = z.object({
  image: z
    .string()
    .max(LIMITS.avatarMaxChars)
    .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/, 'imagem inválida'),
})

export const receiptSchema = z.object({
  image: z
    .string()
    .max(LIMITS.receiptMaxChars)
    .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/, 'imagem inválida'),
})

export const inviteSchema = z.object({ label: z.string().max(60).optional() })

export const prioritySchema = z.object({ receiverId: id.nullable() })



const shareSchema = z.object({ memberId: id, amount: cents })

const itemSchema = z.object({ name: z.string(), amount: cents, memberIds: z.array(id).max(LIMITS.maxMembers) })

const splitSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('equal'), memberIds: z.array(id).max(LIMITS.maxMembers) }),
  z.object({ mode: z.literal('exact'), shares: z.array(shareSchema).max(LIMITS.maxMembers) }),
  z.object({
    mode: z.literal('weights'),
    weights: z.array(z.object({ memberId: id, weight: cents })).max(LIMITS.maxMembers),
  }),
  z.object({
    mode: z.literal('items'),
    items: z.array(itemSchema),
    serviceFee: cents,
    discount: cents,
  }),
])

export const entrySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('expense'),
    description: z.string(),
    amount: cents,
    paidBy: id,
    date,
    category: z.enum(CATEGORY_IDS).nullable().optional(),
    split: splitSchema,
  }),
  z.object({
    kind: z.literal('payment'),
    amount: cents,
    from: id,
    to: id,
    date,
  }),
])

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(LIMITS.emailMax)
  .pipe(z.email('e-mail inválido'))

export const googleSchema = z.object({ credential: z.string().min(20).max(4096) })

export const otpRequestSchema = z.object({ email })

export const otpVerifySchema = z.object({
  email,
  code: z.string().regex(/^\d{6}$/, 'código de 6 dígitos'),
})

export const joinSchema = z.union([z.object({ memberId: id }), z.object({ newName: z.string() })])

export const adminJoinSchema = z.object({ groupId: id, memberId: id.optional() })

export const groupSchema = z.object({ name: z.string(), memberName: z.string().optional() })

export const profileSchema = z.object({ name: z.string() })

export const feedbackSchema = z.object({ message: z.string().max(LIMITS.feedbackMax * 2) })

export const onboardingSchema = z.object({ name: z.string(), pixKey: z.string().max(200).nullable().optional() })

export const pixSchema = z.object({ pixKey: z.string().max(200).nullable() })
