import type { Mode } from '../types.ts'

interface ModePickerProps {
  mode: Mode
  onChange: (mode: Mode) => void
}

// TODO (Step 3): one card/tab per mode (MCQ, Text, Native language, Hybrid) with a
// short description; highlight the active one and call onChange on click.
export default function ModePicker({ mode }: ModePickerProps) {
  return <div>ModePicker placeholder (current: {mode})</div>
}
