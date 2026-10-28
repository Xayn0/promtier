import Badge from './ui/Badge.tsx'
import Card from './ui/Card.tsx'

interface ComingSoonProps {
  title: string
  description: string
}

// Placeholder for the modes that aren't built yet.
export default function ComingSoon({ title, description }: ComingSoonProps) {
  return (
    <Card className="flex flex-col items-start gap-3">
      <Badge tone="accent">Coming soon</Badge>
      <h2 className="text-[21px] leading-7">{title}</h2>
      <p className="text-fg-muted">{description}</p>
    </Card>
  )
}
