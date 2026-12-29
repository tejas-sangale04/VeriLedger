import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import type { Industry } from '@/lib/catalogue'

export interface Product {
  code: string
  name: string
  unit: string
  hsn: string
  industry: Industry
  tax_rate: string | null
  verified: boolean
  source: string | null
  verified_at: string | null
  active: boolean
  revision: number
}

export const useProducts = () => useQuery({
  queryKey: ['products'],
  queryFn: () => apiFetch<Product[]>('/products'),
})

export const orderable = (product: Product) =>
  product.active && product.verified && product.tax_rate !== null

