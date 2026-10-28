interface ResultViewProps {
  prompt: string | null
  loading: boolean
  error: string | null
}

// TODO (Step 3): show the generated prompt in a readable block with a copy button,
// a loading state and error message, plus "regenerate" / "start over" actions.
export default function ResultView(_props: ResultViewProps) {
  return <div>ResultView placeholder</div>
}
