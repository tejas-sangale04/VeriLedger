import * as React from 'react'

import { formControl } from './form-control'
import { cn } from '@/lib/utils'

function NativeSelect({ className, ...props }: React.ComponentProps<'select'>) {
  return (
    <select
      data-slot="native-select"
      className={cn(
        formControl,
        'h-9 py-1',
        className,
      )}
      {...props}
    />
  )
}

export { NativeSelect }
