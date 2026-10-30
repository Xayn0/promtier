export default function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-5 text-xs text-fg-subtle sm:flex-row sm:justify-between sm:gap-4 sm:px-6">
        <p>Your text is sent to an AI provider to write your prompt. Nothing is stored on our servers.</p>
        <p>© {new Date().getFullYear()} Promtier</p>
      </div>
    </footer>
  )
}
