import * as React from 'react'

import { formControl } from './form-control'
import { cn } from '@/lib/utils'

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        formControl,
        'h-9 py-1',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
