import type { Mode } from '../types.ts'
import Tabs from './ui/Tabs.tsx'

interface ModePickerProps {
  mode: Mode
  onChange: (mode: Mode) => void
}

export const MODE_ID_PREFIX = 'mode'

const MODES: { id: Mode; label: string }[] = [
  { id: 'mcq', label: 'Multiple choice' },
  { id: 'text', label: 'Free text' },
  { id: 'native', label: 'Deutsch' },
  { id: 'hybrid', label: 'Hybrid' },
]

export default function ModePicker({ mode, onChange }: ModePickerProps) {
  return <Tabs label="Input mode" items={MODES} value={mode} onChange={onChange} idPrefix={MODE_ID_PREFIX} />
}
