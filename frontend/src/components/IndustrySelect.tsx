import { industries, type Industry } from '@/lib/catalogue'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'

interface Props {
  value: string
  onChange: (value: Industry) => void
  disabled?: boolean
}

export function IndustrySelect({ value, onChange, disabled }: Props) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="industry">Company industry</Label>
      <NativeSelect id="industry" required disabled={disabled} value={value}
        aria-describedby="industry-help" onChange={e => onChange(e.target.value as Industry)}>
        <option value="" disabled>Select an industry</option>
        {Object.entries(industries).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </NativeSelect>
      <p id="industry-help" className="text-xs text-muted-foreground">
        Determines which products appear in your catalogue.
      </p>
    </div>
  )
}
