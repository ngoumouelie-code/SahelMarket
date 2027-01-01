export type PeriodPreset = 'today' | 'week' | 'month' | 'custom'
export type ExpenseCategory = 'transport' | 'rent' | 'electricity' | 'labor' | 'other'
export type MovementType = 'initial' | 'purchase' | 'sale' | 'adjustment' | 'loss' | 'return' | 'reversal'
export type ExportDataset = 'products' | 'sales' | 'expenses' | 'stock_movements' | 'price_history'

export interface Profile {
  id: string
  full_name: string | null
  phone: string | null
  email: string | null
}

export interface Business {
  id: string
  name: string
  currency: string
  timezone: string
}

export interface UnitSpec {
  unit: string
  allow_decimal_quantity: boolean
}

export interface ProductMeta {
  standard_units: UnitSpec[]
  used_categories: string[]
  used_units: UnitSpec[]
}

export interface Product {
  id: string
  business_id: string
  name: string
  category: string | null
  unit: string
  allow_decimal_quantity: boolean
  purchase_price: number
  sale_price: number
  quantity: string | number
  low_stock_threshold: string | number
  is_low_stock: boolean
  unit_margin: number
  margin_warning: string | null
  is_active: boolean
  created_at: string
}

export interface PriceHistoryEntry {
  id: string
  product_id: string
  price_type: 'purchase' | 'sale'
  old_price: number | null
  new_price: number
  effective_unit_cost: number | null
  delta: number | null
  delta_percent: number | null
  reason: string
  stock_movement_id: string | null
  note: string | null
  created_at: string
}

export interface PriceHistoryResponse {
  product_id: string
  product_name: string
  unit: string
  price_type: 'purchase' | 'sale'
  currency: string
  summary: {
    current_price: number
    entries_count: number
    first_price: number
    last_price: number
    total_change: number | null
    total_change_percent: number | null
    first_supplier_cost: number | null
    last_supplier_cost: number | null
    supplier_change: number | null
    supplier_change_percent: number | null
    min_price: number
    max_price: number
    average_price: number
    trend: 'up' | 'down' | 'stable'
  }
  history: PriceHistoryEntry[]
}

export interface DashboardMetrics {
  currency: string
  timezone: string
  period: string
  range_start: string
  range_end: string
  revenue: number
  cost_of_goods_sold: number
  margin: number
  expenses: number
  net_estimated_result: number
  sales_count: number
  products_count: number
  low_stock_count: number
  low_stock_products: Array<{
    id: string
    name: string
    unit: string
    quantity: string | number
    low_stock_threshold: string | number
  }>
  expenses_by_category: Array<{
    category: ExpenseCategory
    label: string
    total: number
  }>
}

export interface DailySeriesPoint {
  date: string
  revenue: number
  cost: number
  margin: number
  expenses: number
  net_estimated_result: number
  sales_count: number
}

export interface TopProduct {
  product_id: string
  product_name: string
  unit: string
  total_quantity: string | number
  total_revenue: number
  total_cost: number
  gross_margin: number
}

export interface SaleSummary {
  id: string
  total_amount: number
  total_cost: number
  gross_margin: number
  status: 'completed' | 'cancelled'
  sold_at: string
}

export interface SaleDetail {
  id: string
  business_id: string
  status: 'completed' | 'cancelled'
  sold_at: string
  cancelled_at: string | null
  cancel_reason: string | null
  total_amount: number
  total_cost: number
  gross_margin: number
  items: Array<{
    id: string
    product_id: string
    product_name: string
    unit: string
    quantity: string | number
    unit_sale_price: number
    unit_cost_price: number
    line_total: number
    line_margin: number
  }>
}

export interface HistoryResponse {
  period: string
  range_start: string
  range_end: string
  limit: number
  offset: number
  sales: SaleSummary[]
  expenses: Array<{
    id: string
    category: ExpenseCategory
    label: string
    amount: number
    description: string | null
    occurred_at: string
  }>
  movements: Array<{
    id: string
    product_id: string
    product_name: string
    product_unit: string
    movement_type: MovementType
    quantity_delta: string | number
    unit_cost: number | null
    note: string | null
    created_at: string
  }>
}

export interface PriceChangeItem {
  id: string
  product_id: string
  product_name: string
  unit: string
  price_type: 'purchase' | 'sale'
  old_price: number
  new_price: number
  effective_unit_cost: number | null
  delta: number
  delta_percent: number | null
  direction: 'up' | 'down' | 'stable'
  reason: string
  note: string | null
  created_at: string
}

export interface AICandidate {
  id: string
  name: string
  unit: string
  sale_price: number | null
  available_stock: string | null
  score: number
}

export interface AIProposalItem {
  product_id: string | null
  product_name: string | null
  unit: string | null
  allow_decimal_quantity: boolean | null
  quantity: string | number | null
  mentioned_unit_price: number | null
  catalog_unit_price: number | null
  unit_cost: number | null
  available_stock: string | number | null
  estimated_total: number | null
  stock_warning: string | null
  match_status: 'matched' | 'ambiguous' | 'not_found'
  candidates: AICandidate[]
}

export interface AIProposal {
  type: 'sale' | 'expense' | 'stock_entry' | 'stock_adjustment' | 'query' | 'unknown'
  product_id: string | null
  product_name: string | null
  quantity: string | number | null
  unit_price: number | null
  amount: number | null
  category: ExpenseCategory | null
  movement_type: 'loss' | 'return' | 'adjustment' | null
  direction: 'increase' | 'decrease' | null
  note: string | null
  items: AIProposalItem[]
  estimated_total: number | null
  warnings: string[]
  currency: 'XAF'
  requires_confirmation: boolean
}

export interface AIInterpretResponse {
  interaction_id: string
  mode: 'proposal' | 'answer' | 'unknown'
  provider: string
  model: string | null
  latency_ms: number
  expires_at?: string | null
  proposal?: AIProposal
  answer?: string
  data?: unknown
  requires_confirmation?: boolean
}

export interface AIHistoryItem {
  id: string
  input_text: string
  intent: string | null
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired' | 'answered' | 'failed'
  provider: string | null
  model_name: string | null
  latency_ms: number | null
  confirmed: boolean
  result_reference_id: string | null
  response_text: string | null
  error_message: string | null
  created_at: string
  confirmed_at: string | null
}
