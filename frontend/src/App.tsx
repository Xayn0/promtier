// App shell.
//
// TODO (Step 3):
// - Hold the selected Mode in state; render <ModePicker> and the matching component from ./modes.
// - Each mode builds a GeneratePromptRequest and calls generatePrompt() from ./api/client.
// - Show the result (or loading/error) in <ResultView>.
// TODO (Step 4): header/footer, layout polish, responsive design.

export default function App() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 p-8 text-center">
      <h1 className="text-4xl font-semibold">Promtier</h1>
      <p className="text-gray-500">Turn what you want into a better prompt.</p>
    </main>
  )
}
