import { CATEGORY_IDS } from '../shared/categories'
import { z } from 'zod'
import { LIMITS } from '../shared/contract'
import { QUANTITY_MAX, SHOPPING_CATEGORY_IDS, SHOPPING_UNIT_IDS } from '../shared/shopping'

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

const dataImage = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/, 'imagem inválida')

export const avatarSchema = z.object({
  image: dataImage(LIMITS.avatarMaxChars),
  full: dataImage(LIMITS.avatarFullMaxChars).optional(),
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
    id: z.uuid().optional(),
    kind: z.literal('expense'),
    description: z.string(),
    amount: cents,
    paidBy: id,
    date,
    category: z.enum(CATEGORY_IDS).nullable().optional(),
    split: splitSchema,
  }),
  z.object({
    id: z.uuid().optional(),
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

export const shoppingMoveSchema = z.object({ eventId: id.nullable() })

export const groupSchema = z.object({ name: z.string(), memberName: z.string().optional() })

export const profileSchema = z.object({ name: z.string() })

export const feedbackSchema = z.object({ message: z.string().max(LIMITS.feedbackMax * 2) })

export const onboardingSchema = z.object({ name: z.string(), pixKey: z.string().max(200).nullable().optional() })

export const pixSchema = z.object({ pixKey: z.string().max(200).nullable() })

const milli = z.number().int().min(1).max(QUANTITY_MAX)

const optionalText = (max: number) => z.string().max(max).nullable().optional()

export const shoppingEventSchema = z.object({
  name: z.string(),
  location: optionalText(LIMITS.descriptionMax),
  startDate: date.nullable().optional(),
  endDate: date.nullable().optional(),
  budget: cents.min(0).max(LIMITS.amountMax).nullable().optional(),
})

export const shoppingEventPatchSchema = shoppingEventSchema.partial()

export const shoppingListSchema = z.object({
  name: z.string(),
  description: optionalText(LIMITS.shoppingTextMax),
  eventId: id.nullable().optional(),
  dueDate: date.nullable().optional(),
})

export const shoppingListPatchSchema = shoppingListSchema.partial()

export const shoppingBillSchema = z.object({ memberIds: z.array(id).min(1).max(LIMITS.maxMembers), date })

export const shoppingDuplicateSchema = z.object({ name: z.string().optional() })

export const shoppingItemSchema = z.object({
  name: z.string(),
  category: z.enum(SHOPPING_CATEGORY_IDS),
  quantity: milli.nullable(),
  unit: z.enum(SHOPPING_UNIT_IDS),
  notes: optionalText(LIMITS.shoppingNotesMax),
  optional: z.boolean().optional(),
  state: z.enum(['active', 'already_have', 'cancelled']).optional(),
})

export const shoppingItemPatchSchema = shoppingItemSchema.partial().extend({ listId: id.optional() })

export const shoppingPurchaseSchema = z.object({
  quantity: milli.nullable(),
  total: cents.min(0).max(LIMITS.amountMax).nullable(),
  memberId: id.optional(),
})

export const shoppingPurchaseCreateSchema = shoppingPurchaseSchema.extend({ id: z.uuid().optional() })

export const shoppingPurchasePatchSchema = shoppingPurchaseSchema.partial()
