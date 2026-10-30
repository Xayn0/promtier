import { modKeyLabel } from '../lib/keyboard.ts'

const MOD_KEY = modKeyLabel()

// "Ctrl + Enter" (or "⌘ + Enter" on a Mac) next to a submit button. Only for devices with a
// mouse or trackpad: touch-only screens have no Ctrl or ⌘ key. any-pointer-fine matches when
// any fine pointer (mouse, trackpad, pen) exists.
export default function ShortcutHint() {
  return (
    <span className="hidden text-xs whitespace-nowrap text-fg-subtle any-pointer-fine:inline">
      <kbd className="rounded-sm border border-line-strong px-1.5 py-0.5 font-sans">{MOD_KEY}</kbd>
      {' + '}
      <kbd className="rounded-sm border border-line-strong px-1.5 py-0.5 font-sans">Enter</kbd>
    </span>
  )
}
