import { useQuery } from '@tanstack/react-query'

import { apiFetch } from '@/lib/api'

export type Company = { name: string; gstin: string | null; address: string | null }
export const companyKey = ['me', 'company'] as const
export const useCompany = () => useQuery({
  queryKey: companyKey,
  queryFn: () => apiFetch<Company | null>('/me/company'),
})
