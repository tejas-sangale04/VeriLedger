import { Eye, EyeOff } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Input } from '@/components/ui/input'

type Props = Omit<ComponentProps<'input'>, 'type'> & {
  visible: boolean
  onToggle: () => void
  toggleLabel?: string
}

export function PasswordInput({ visible, onToggle, toggleLabel = 'password', ...props }: Props) {
  return (
    <div className="relative">
      <Input {...props} type={visible ? 'text' : 'password'} className="h-10 pr-10" />
      <button type="button" aria-label={(visible ? 'Hide ' : 'Show ') + toggleLabel} onClick={onToggle}
        className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-md text-muted-foreground hover:text-foreground">
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
}
