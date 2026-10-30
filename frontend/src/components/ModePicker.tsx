import type { Mode } from '../types.ts'
import { MODE_LABELS, TAB_ORDER } from '../content/modes.ts'
import Tabs from './ui/Tabs.tsx'

interface ModePickerProps {
  mode: Mode
  onChange: (mode: Mode) => void
}

export const MODE_ID_PREFIX = 'mode'

const TABS = TAB_ORDER.map((id) => ({ id, label: MODE_LABELS[id] }))

export default function ModePicker({ mode, onChange }: ModePickerProps) {
  return <Tabs label="Input mode" items={TABS} value={mode} onChange={onChange} idPrefix={MODE_ID_PREFIX} />
}
