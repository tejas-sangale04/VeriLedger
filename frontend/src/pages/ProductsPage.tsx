import { useProducts } from '@/lib/products'
import { ProductMaster } from './ProductMaster'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { ErrorState, LoadingState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { apiFetch } from '@/lib/api'
import { catalogue, industries, type Industry } from '@/lib/catalogue'

const key = ['me', 'industry']
type Preference = { industry: Industry }

export function ProductsPage() {
  const preference = useQuery({ queryKey: key, queryFn: () => apiFetch<Preference | null>('/me/industry') })
  const products = useProducts()
  if (preference.isPending) return <LoadingState />
  if (preference.isError) return <ErrorState error={preference.error} />
  const industry = preference.data?.industry
  if (!industry) return (
    <Card><CardContent>
      Choose your industry once on <Link className="underline" to="/">Home</Link> to see your product catalogue.
    </CardContent></Card>
  )
  const savedNames = new Set(products.data?.map(p => p.name.trim().toLowerCase()))
  const starters = industry ? catalogue[industry].filter(([name]) => !savedNames.has(name.toLowerCase())) : []
  return (
    <>
      <PageHeader title="Product Master" description={industry ? industries[industry] + " · Select verified products for purchase orders." : "Your product catalogue"} />
      <Card>
        <CardContent className="grid gap-6">
          <ProductMaster industry={industry} products={products} />
          {industry && products.isSuccess && starters.length > 0 && <>
            <div>
              <h2 className="font-semibold">{industries[industry]} starter products</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                These examples are not verified. Opening one creates a custom line where you must select GST.
              </p>
            </div>
            <ul className="divide-y border-y">
              {starters.map(([name, unit]) => (
                <li key={name} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div><p className="font-medium">{name}</p>
                    <p className="text-sm text-muted-foreground">Unit · {unit}</p></div>
                  <Button variant="outline" size="sm" asChild>
                    <Link to={'/purchase-orders/new?product=' + encodeURIComponent(name)}
                      aria-label={'Create PO for ' + name}><Plus /> Create PO</Link>
                  </Button>
                </li>
              ))}
            </ul>
          </>}
        </CardContent>
      </Card>
    </>
  )
}
