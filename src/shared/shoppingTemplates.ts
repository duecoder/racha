import type { ShoppingCategoryId, ShoppingUnit } from './shopping'

export type TemplateItem = { name: string; category: ShoppingCategoryId; quantity: number | null; unit: ShoppingUnit; notes?: string }

export type TemplateList = { key: string; name: string; dueDate: string; items: TemplateItem[] }

export type ShoppingTemplate = {
  key: string
  title: string
  event: { name: string; startDate: string; endDate: string }
  lists: TemplateList[]
}

const WATER_NOTE = 'Dispensável se houver filtro de água no local.'

function item(category: ShoppingCategoryId, name: string, quantity: number | null, unit: ShoppingUnit): TemplateItem {
  const base: TemplateItem = { name, category, quantity: quantity === null ? null : Math.round(quantity * 1000), unit }
  return name === 'Água' ? { ...base, notes: WATER_NOTE } : base
}

const COMPRA_INICIAL: TemplateItem[] = [
  item('mercearia', 'Arroz', 5, 'kg'),
  item('mercearia', 'Farofa', 2, 'kg'),
  item('mercearia', 'Batata palha', 1, 'kg'),
  item('mercearia', 'Proteína de soja seca', 1, 'kg'),
  item('mercearia', 'Pão de forma', 5, 'pacote'),
  item('mercearia', 'Café', 1, 'kg'),
  item('mercearia', 'Filtros de café', null, 'pacote'),
  item('mercearia', 'Açúcar', 1, 'kg'),
  item('mercearia', 'Adoçante', null, 'un'),
  item('mercearia', 'Petiscos', 3, 'kg'),
  item('mercearia', 'Ketchup', 1, 'kg'),
  item('mercearia', 'Mostarda', 500, 'g'),
  item('mercearia', 'Maionese', 1, 'kg'),
  item('mercearia', 'Barbecue', 500, 'g'),
  item('mercearia', 'Azeite', 500, 'ml'),
  item('mercearia', 'Óleo', 2, 'l'),
  item('mercearia', 'Vinagre', 1, 'l'),
  item('mercearia', 'Sal fino', 1, 'kg'),
  item('mercearia', 'Sal grosso', 1, 'kg'),
  item('mercearia', 'Temperos', null, 'un'),
  item('mercearia', 'Creme de leite', 12, 'caixa'),
  item('mercearia', 'Leite', 12, 'l'),
  item('mercearia', 'Champignon', 400, 'g'),
  item('carnes', 'Carne bovina', 5, 'kg'),
  item('carnes', 'Linguiça', 2, 'kg'),
  item('carnes', 'Frango ou porco para churrasco', 2.5, 'kg'),
  item('carnes', 'Frango para strogonoff', 3.5, 'kg'),
  item('vegetarianos', 'Espetinhos vegetarianos', 15, 'un'),
  item('vegetarianos', 'Queijo coalho', 1.5, 'kg'),
  item('vegetarianos', 'Pão de alho', 30, 'un'),
  item('refrigerados', 'Manteiga', 1, 'kg'),
  item('refrigerados', 'Muçarela', 2, 'kg'),
  item('refrigerados', 'Presunto', 1.5, 'kg'),
  item('refrigerados', 'Requeijão', 1, 'kg'),
  item('refrigerados', 'Ovos', 60, 'un'),
  item('hortifruti', 'Alho', 500, 'g'),
  item('hortifruti', 'Cebola', 4, 'kg'),
  item('hortifruti', 'Tomate', 3, 'kg'),
  item('hortifruti', 'Alface', 1, 'pe'),
  item('hortifruti', 'Pimentão', 1, 'kg'),
  item('hortifruti', 'Cheiro-verde', 5, 'maco'),
  item('hortifruti', 'Limão', 2, 'kg'),
  item('hortifruti', 'Banana', 2, 'kg'),
  item('hortifruti', 'Maçã', 2, 'kg'),
  item('hortifruti', 'Melancia', 1, 'un'),
  item('hortifruti', 'Uva', 1, 'kg'),
  item('bebidas', 'Água', 100, 'l'),
  item('bebidas', 'Suco', 15, 'l'),
  item('bebidas', 'Refrigerante', 24, 'l'),
  item('bebidas', 'Gelo', 20, 'kg'),
  item('utilidades', 'Carvão', 20, 'kg'),
  item('utilidades', 'Acendedor', null, 'un'),
  item('utilidades', 'Papel-alumínio', null, 'rolo'),
  item('utilidades', 'Papel-filme', null, 'rolo'),
  item('utilidades', 'Papel-toalha', null, 'rolo'),
  item('utilidades', 'Guardanapos', null, 'pacote'),
  item('utilidades', 'Espetos', null, 'un'),
  item('limpeza', 'Sacos de lixo', null, 'pacote'),
  item('limpeza', 'Detergente', null, 'un'),
  item('limpeza', 'Esponjas', null, 'un'),
  item('limpeza', 'Papel higiênico', null, 'rolo'),
]

const REPOSICAO: TemplateItem[] = [
  item('mercearia', 'Macarrão', 3, 'kg'),
  item('mercearia', 'Molho de tomate', 4, 'kg'),
  item('mercearia', 'Pão de forma', 3, 'pacote'),
  item('mercearia', 'Pão de hambúrguer', 35, 'un'),
  item('mercearia', 'Parmesão', 400, 'g'),
  item('mercearia', 'Picles', 500, 'g'),
  item('carnes', 'Carne bovina', 3.5, 'kg'),
  item('carnes', 'Linguiça', 1.5, 'kg'),
  item('carnes', 'Frango ou porco para churrasco', 2, 'kg'),
  item('carnes', 'Carne moída', 2, 'kg'),
  item('carnes', 'Hambúrguer tradicional', 26, 'un'),
  item('vegetarianos', 'Hambúrguer vegetariano', 9, 'un'),
  item('vegetarianos', 'Espetinhos vegetarianos', 10, 'un'),
  item('vegetarianos', 'Queijo coalho', 1, 'kg'),
  item('vegetarianos', 'Pão de alho', 25, 'un'),
  item('refrigerados', 'Cheddar', 1, 'kg'),
  item('hortifruti', 'Tomate', 2, 'kg'),
  item('hortifruti', 'Alface', 2, 'pe'),
  item('bebidas', 'Água', 90, 'l'),
  item('bebidas', 'Gelo', 15, 'kg'),
]

export const SHOPPING_TEMPLATES: ShoppingTemplate[] = [
  {
    key: 'reveillon-2027',
    title: 'Operação Réveillon 2027',
    event: { name: 'Operação Réveillon 2027 🎆', startDate: '2026-12-31', endDate: '2027-01-03' },
    lists: [
      { key: 'compra-inicial', name: '🛒 Compra inicial', dueDate: '2026-12-31', items: COMPRA_INICIAL },
      { key: 'reposicao', name: '🔄 Reposição', dueDate: '2027-01-02', items: REPOSICAO },
    ],
  },
]

export function findTemplate(key: string): ShoppingTemplate | undefined {
  return SHOPPING_TEMPLATES.find((template) => template.key === key)
}
