import type { Transfer } from './contract'

export type ScenarioExpense = { description: string; paidBy: string; shares: Record<string, number> }

export type Scenario = {
  id: string
  title: string
  note: string
  members: string[]
  priorities: Record<string, string>
  expenses: ScenarioExpense[]
  payments?: { from: string; to: string; amount: number }[]
  expected: { from: string; to: string; amount: number }[]
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'sem-prioridade',
    title: 'Controle: sem prioridade',
    note: 'Palito deve R$ 100. Sem regra, o maior valor vai para quem tem mais a receber (Ana).',
    members: ['Ana', 'Eduardo', 'Palito'],
    priorities: {},
    expenses: [
      { description: 'Mercado', paidBy: 'Ana', shares: { Palito: 7000 } },
      { description: 'Padaria', paidBy: 'Eduardo', shares: { Palito: 3000 } },
    ],
    expected: [
      { from: 'Palito', to: 'Ana', amount: 7000 },
      { from: 'Palito', to: 'Eduardo', amount: 3000 },
    ],
  },
  {
    id: 'basico',
    title: 'Prioridade básica',
    note: 'Mesmos gastos do controle, mas o recebedor prioritário do Palito é o Eduardo: ele recebe o máximo possível (R$ 30) e o resto vai para a Ana.',
    members: ['Ana', 'Eduardo', 'Palito'],
    priorities: { Palito: 'Eduardo' },
    expenses: [
      { description: 'Mercado', paidBy: 'Ana', shares: { Palito: 7000 } },
      { description: 'Padaria', paidBy: 'Eduardo', shares: { Palito: 3000 } },
    ],
    expected: [
      { from: 'Palito', to: 'Eduardo', amount: 3000 },
      { from: 'Palito', to: 'Ana', amount: 7000 },
    ],
  },
  {
    id: 'credito-grande',
    title: 'Recebedor com crédito de sobra',
    note: 'Eduardo tem R$ 100 a receber. A dívida inteira do Palito (R$ 50) vai para ele; a Ana, sem regra, também paga ao Eduardo.',
    members: ['Ana', 'Eduardo', 'Palito'],
    priorities: { Palito: 'Eduardo' },
    expenses: [{ description: 'Churrasco', paidBy: 'Eduardo', shares: { Ana: 5000, Palito: 5000, Eduardo: 5000 } }],
    expected: [
      { from: 'Palito', to: 'Eduardo', amount: 5000 },
      { from: 'Ana', to: 'Eduardo', amount: 5000 },
    ],
  },
  {
    id: 'sem-credito',
    title: 'Prioridade impossível (ignorada)',
    note: 'Bia escolheu o Caio como prioridade, mas o Caio também deve. A regra é ignorada e os dois pagam à Ana (Bia R$ 40, Caio R$ 20).',
    members: ['Ana', 'Bia', 'Caio'],
    priorities: { Bia: 'Caio' },
    expenses: [{ description: 'Pizza', paidBy: 'Ana', shares: { Ana: 3000, Bia: 4000, Caio: 2000 } }],
    expected: [
      { from: 'Bia', to: 'Ana', amount: 4000 },
      { from: 'Caio', to: 'Ana', amount: 2000 },
    ],
  },
  {
    id: 'disputa',
    title: 'Dois devedores, mesmo recebedor',
    note: 'Palito e Bia querem pagar ao Eduardo, que só tem R$ 60 a receber. O maior devedor (Bia) fica com a vaga; o Palito paga à Ana.',
    members: ['Ana', 'Bia', 'Eduardo', 'Palito'],
    priorities: { Palito: 'Eduardo', Bia: 'Eduardo' },
    expenses: [
      { description: 'Ingressos', paidBy: 'Eduardo', shares: { Bia: 6000 } },
      { description: 'Jantar', paidBy: 'Ana', shares: { Palito: 5000, Bia: 4000 } },
    ],
    expected: [
      { from: 'Bia', to: 'Eduardo', amount: 6000 },
      { from: 'Palito', to: 'Ana', amount: 5000 },
      { from: 'Bia', to: 'Ana', amount: 4000 },
    ],
  },
  {
    id: 'quitado',
    title: 'Tudo quitado',
    note: 'Prioridade definida, mas já está tudo acertado: "Como acertar" fica vazio.',
    members: ['Ana', 'Eduardo', 'Palito'],
    priorities: { Palito: 'Eduardo' },
    expenses: [{ description: 'Cinema', paidBy: 'Ana', shares: { Palito: 4000 } }],
    payments: [{ from: 'Palito', to: 'Ana', amount: 4000 }],
    expected: [],
  },
]

export function namedTransfers(transfers: Transfer[], names: (id: string) => string): Scenario['expected'] {
  return transfers.map((transfer) => ({ from: names(transfer.from), to: names(transfer.to), amount: transfer.amount }))
}
