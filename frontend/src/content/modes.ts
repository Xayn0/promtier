// The user-facing name of each mode, used by the mode tabs and the example cards. The ids stay
// the API's mode names ('native' is shown as "Your language").

import type { Mode } from '../types.ts'

export const MODE_LABELS: Record<Mode, string> = {
  mcq: 'Multiple choice',
  text: 'Free text',
  native: 'Your language',
  hybrid: 'Hybrid',
}

// Tab order, left to right.
export const TAB_ORDER: Mode[] = ['mcq', 'text', 'native', 'hybrid']
