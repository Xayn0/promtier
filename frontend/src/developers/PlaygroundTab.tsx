import { useEffect, useId, useState, type FormEvent } from 'react'
import * as devApi from '../api/devClient.ts'
import { describeError } from '../content/errors.ts'
import type { UseAuthResult } from '../hooks/useAuth.ts'
import type { ConversationMessage, ConversationSummary, Profile, QualityTier, RewriteResponse } from '../types.ts'
import { useToast } from '../components/toast/useToast.ts'
import Badge from '../components/ui/Badge.tsx'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import TextButton from '../components/ui/TextButton.tsx'
import Textarea from '../components/ui/Textarea.tsx'

interface PlaygroundTabProps {
  profiles: Profile[]
  selectedProfileId: string
  onSelectProfileId: (id: string) => void
  withAuth: UseAuthResult['withAuth']
}

const SELECT_CLASS =
  'min-h-control w-full rounded-md border border-line-input bg-surface-sunken px-3 text-base text-fg focus:border-accent focus:outline-none sm:text-[15px]'

function parseOptionalJsonObject(
  raw: string,
  fieldLabel: string,
): { value: Record<string, unknown> | undefined; error: string | null } {
  const trimmed = raw.trim()
  if (!trimmed) return { value: undefined, error: null }
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { value: undefined, error: `${fieldLabel} must be a JSON object, e.g. {"screen": "editor"}.` }
    }
    return { value: parsed as Record<string, unknown>, error: null }
  } catch {
    return { value: undefined, error: `${fieldLabel} is not valid JSON.` }
  }
}

export default function PlaygroundTab({
  profiles,
  selectedProfileId,
  onSelectProfileId,
  withAuth,
}: PlaygroundTabProps) {
  const toast = useToast()
  const profileSelectId = useId()
  const tierSelectId = useId()
  const threadSelectId = useId()

  const activeProfileId = profiles.some((p) => p.id === selectedProfileId) ? selectedProfileId : (profiles[0]?.id ?? '')

  const [tierOverride, setTierOverride] = useState<QualityTier | ''>('')
  const [contextJson, setContextJson] = useState('')
  const [contextError, setContextError] = useState<string | null>(null)
  const [promptInput, setPromptInput] = useState('')
  const [rewriteError, setRewriteError] = useState<string | null>(null)
  const [rewriting, setRewriting] = useState(false)

  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [turnCount, setTurnCount] = useState(0)
  const [messageCount, setMessageCount] = useState(0)
  const [latestRewrite, setLatestRewrite] = useState<RewriteResponse | null>(null)
  const [transcript, setTranscript] = useState<ConversationMessage[]>([])

  const [assistantReply, setAssistantReply] = useState('')
  const [assistantMetadataJson, setAssistantMetadataJson] = useState('')
  const [assistantMetadataError, setAssistantMetadataError] = useState<string | null>(null)
  const [appending, setAppending] = useState(false)
  const [appendError, setAppendError] = useState<string | null>(null)
  const [mutatingThread, setMutatingThread] = useState<'reset' | 'delete' | null>(null)

  useEffect(() => {
    if (!activeProfileId) return
    let cancelled = false
    withAuth((token) => devApi.listConversations(token, { profileId: activeProfileId, limit: 20 }))
      .then((list) => {
        if (!cancelled) setConversations(list)
      })
      .catch(() => {
        if (!cancelled) setConversations([])
      })
    return () => {
      cancelled = true
    }
  }, [activeProfileId, withAuth])

  const visibleConversations = activeProfileId ? conversations : []

  function resetLocalThread() {
    setConversationId(null)
    setTurnCount(0)
    setMessageCount(0)
    setLatestRewrite(null)
    setTranscript([])
    setAssistantReply('')
    setAssistantMetadataJson('')
    setAssistantMetadataError(null)
    setAppendError(null)
  }

  function handleProfileChange(nextId: string) {
    onSelectProfileId(nextId)
    resetLocalThread()
  }

  async function handleSelectConversation(nextId: string) {
    if (!nextId) {
      resetLocalThread()
      return
    }
    try {
      const detail = await withAuth((token) => devApi.getConversation(token, nextId))
      setConversationId(detail.id)
      setTurnCount(detail.turnCount)
      setMessageCount(detail.messageCount)
      setTranscript(detail.messages)
      setLatestRewrite(null)
      setRewriteError(null)
    } catch (err) {
      const described = describeError(err)
      toast.error(`${described.title}. ${described.message}`)
    }
  }

  async function handleRewrite(e: FormEvent) {
    e.preventDefault()
    if (!activeProfileId) {
      setRewriteError('Create a profile first to test rewrites.')
      return
    }
    const trimmedPrompt = promptInput.trim()
    if (!trimmedPrompt) {
      setRewriteError('Enter a user prompt to rewrite.')
      return
    }

    const parsedContext = parseOptionalJsonObject(contextJson, 'Runtime context')
    setContextError(parsedContext.error)
    if (parsedContext.error) return

    setRewriting(true)
    setRewriteError(null)
    try {
      const result = await withAuth((token) =>
        devApi.playgroundRewrite(token, {
          prompt: trimmedPrompt,
          profileId: activeProfileId,
          conversationId: conversationId ?? undefined,
          context: parsedContext.value,
          tier: tierOverride || undefined,
          persist: true,
        }),
      )

      setLatestRewrite(result)
      setConversationId(result.conversationId)
      setTurnCount(result.turnCount)
      setMessageCount(result.messageCount)
      setPromptInput('')
      setTranscript((prev) => [
        ...prev,
        {
          id: result.requestId || `turn-${Date.now()}`,
          seq: prev.length + 1,
          role: 'user',
          content: trimmedPrompt,
          rewrittenContent: result.rewrittenPrompt,
          context: parsedContext.value ?? null,
          metadata: null,
          tokenEst: result.usage.estimatedInputTokens,
          createdAt: new Date().toISOString(),
        },
      ])

      if (result.conversationId) {
        withAuth((token) => devApi.listConversations(token, { profileId: activeProfileId, limit: 20 }))
          .then(setConversations)
          .catch(() => {})
      }
    } catch (err) {
      const described = describeError(err)
      setRewriteError(described.message)
      toast.error(`${described.title}. ${described.message}`)
    } finally {
      setRewriting(false)
    }
  }

  async function handleAppendAssistant(e: FormEvent) {
    e.preventDefault()
    if (!conversationId) return
    const trimmedReply = assistantReply.trim()
    if (!trimmedReply) {
      setAppendError('Enter a simulated assistant reply to record.')
      return
    }

    const parsedMeta = parseOptionalJsonObject(assistantMetadataJson, 'Assistant metadata')
    setAssistantMetadataError(parsedMeta.error)
    if (parsedMeta.error) return

    setAppending(true)
    setAppendError(null)
    try {
      const appended = await withAuth((token) =>
        devApi.appendPlaygroundMessage(token, conversationId, {
          role: 'assistant',
          content: trimmedReply,
          metadata: parsedMeta.value,
        }),
      )
      setTurnCount(appended.turnCount)
      setMessageCount(appended.messageCount)
      setTranscript((prev) => [...prev, ...appended.messages])
      setAssistantReply('')
      setAssistantMetadataJson('')
      toast.success('Assistant reply recorded')
    } catch (err) {
      const described = describeError(err)
      setAppendError(described.message)
      toast.error(`${described.title}. ${described.message}`)
    } finally {
      setAppending(false)
    }
  }

  async function handleResetHistory() {
    if (!conversationId) return
    setMutatingThread('reset')
    try {
      await withAuth((token) => devApi.deleteConversation(token, conversationId, true))
      setTurnCount(0)
      setMessageCount(0)
      setTranscript([])
      setLatestRewrite(null)
      toast.success('Conversation history reset')
    } catch (err) {
      const described = describeError(err)
      toast.error(`${described.title}. ${described.message}`)
    } finally {
      setMutatingThread(null)
    }
  }

  async function handleDeleteThread() {
    if (!conversationId) return
    setMutatingThread('delete')
    try {
      const deletedId = conversationId
      await withAuth((token) => devApi.deleteConversation(token, deletedId, false))
      resetLocalThread()
      setConversations((prev) => prev.filter((c) => c.id !== deletedId))
      toast.success('Conversation deleted')
    } catch (err) {
      const described = describeError(err)
      toast.error(`${described.title}. ${described.message}`)
    } finally {
      setMutatingThread(null)
    }
  }

  async function copyRewritten(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Rewritten prompt copied')
    } catch {
      toast.error("Couldn't copy. Select the rewritten prompt and copy it manually.")
    }
  }

  if (profiles.length === 0) {
    return (
      <Card>
        <h2 className="text-xl leading-7">Playground</h2>
        <p className="mt-3 text-sm text-fg-muted">
          Create a profile in the <strong>Profiles</strong> tab first, then return here to test stateful multi-turn
          prompt rewrites.
        </p>
      </Card>
    )
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.05fr_1fr] lg:items-start">
      <div className="flex min-w-0 flex-col gap-6">
        <Card className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl leading-7">Send a rewrite turn</h2>
            {conversationId && (
              <TextButton size="xs" onClick={resetLocalThread}>
                New thread
              </TextButton>
            )}
          </div>

          <form onSubmit={handleRewrite} className="mt-5 flex flex-col gap-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <label htmlFor={profileSelectId} className="text-sm font-medium text-fg">
                  Profile
                </label>
                <select
                  id={profileSelectId}
                  value={activeProfileId}
                  onChange={(e) => handleProfileChange(e.target.value)}
                  className={SELECT_CLASS}
                >
                  {profiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor={tierSelectId} className="text-sm font-medium text-fg">
                  Quality tier
                </label>
                <select
                  id={tierSelectId}
                  value={tierOverride}
                  onChange={(e) => setTierOverride(e.target.value as QualityTier | '')}
                  className={SELECT_CLASS}
                >
                  <option value="">Profile default</option>
                  <option value="fast">Fast</option>
                  <option value="balanced">Balanced</option>
                  <option value="quality">Quality</option>
                </select>
              </div>
            </div>

            {visibleConversations.length > 0 && (
              <div className="flex flex-col gap-2">
                <label htmlFor={threadSelectId} className="text-sm font-medium text-fg">
                  Active conversation
                </label>
                <select
                  id={threadSelectId}
                  value={conversationId ?? ''}
                  onChange={(e) => handleSelectConversation(e.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">Start a new conversation</option>
                  {visibleConversations.map((conv) => (
                    <option key={conv.id} value={conv.id}>
                      {conv.title || conv.externalId || conv.id} ({conv.turnCount}{' '}
                      {conv.turnCount === 1 ? 'turn' : 'turns'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <Textarea
              label="Runtime context (optional JSON)"
              value={contextJson}
              onChange={(e) => {
                setContextJson(e.target.value)
                if (contextError) setContextError(null)
              }}
              error={contextError}
              placeholder='{"screen": "canvas", "selectedNode": "hero-title"}'
              hint="Structured app state passed alongside this turn."
              className="min-h-24 font-mono text-sm"
            />

            <Textarea
              label="User prompt"
              value={promptInput}
              onChange={(e) => {
                setPromptInput(e.target.value)
                if (rewriteError) setRewriteError(null)
              }}
              placeholder="e.g. Make the headline punchier and keep it under 8 words"
              className="min-h-28"
              required
            />

            {rewriteError && (
              <p
                role="alert"
                className="rounded-md border border-danger/40 bg-surface-sunken px-3 py-2 text-sm text-danger"
              >
                {rewriteError}
              </p>
            )}

            <div className="pt-1">
              <Button type="submit" loading={rewriting}>
                Rewrite
              </Button>
            </div>
          </form>
        </Card>

        {conversationId && (
          <Card className="min-w-0">
            <h2 className="text-xl leading-7">Record simulated assistant reply</h2>
            <p className="mt-1 text-sm text-fg-muted">
              Store what your downstream AI answered so the next rewrite turn has full multi-turn context.
            </p>

            <form onSubmit={handleAppendAssistant} className="mt-4 flex flex-col gap-4" noValidate>
              <Textarea
                label="Simulated assistant reply"
                value={assistantReply}
                onChange={(e) => {
                  setAssistantReply(e.target.value)
                  if (appendError) setAppendError(null)
                }}
                placeholder="e.g. Updated the hero headline to 'Ship prompts that stick.'"
                className="min-h-24"
                required
              />

              <Textarea
                label="Assistant metadata (optional JSON)"
                value={assistantMetadataJson}
                onChange={(e) => {
                  setAssistantMetadataJson(e.target.value)
                  if (assistantMetadataError) setAssistantMetadataError(null)
                }}
                error={assistantMetadataError}
                placeholder='{"canvasAction": "update_text", "nodeId": "hero-title"}'
                hint="Optional action or canvas metadata attached to the assistant turn."
                className="min-h-24 font-mono text-sm"
              />

              {appendError && (
                <p
                  role="alert"
                  className="rounded-md border border-danger/40 bg-surface-sunken px-3 py-2 text-sm text-danger"
                >
                  {appendError}
                </p>
              )}

              <div>
                <Button type="submit" variant="secondary" loading={appending}>
                  Record assistant reply
                </Button>
              </div>
            </form>
          </Card>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        <section
          aria-label="Latest rewritten prompt"
          aria-live="polite"
          className="flex min-w-0 flex-col gap-4 rounded-lg border border-paper-line bg-paper p-4 text-ink sm:p-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl leading-7 text-ink">Rewritten prompt</h2>
            {latestRewrite && (
              <span className="text-xs text-ink-muted">
                {latestRewrite.provider} · {latestRewrite.model} · {latestRewrite.latencyMs} ms
              </span>
            )}
          </div>

          {latestRewrite ? (
            <>
              <pre className="rounded-md border border-paper-line bg-paper/60 p-3 font-mono text-[13px] leading-6 break-words whitespace-pre-wrap text-ink select-text">
                {latestRewrite.rewrittenPrompt}
              </pre>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-paper-line pt-3 text-xs text-ink-muted">
                <span>
                  Tokens: {latestRewrite.usage.totalTokens ?? latestRewrite.usage.estimatedInputTokens}
                  {latestRewrite.usage.totalTokens == null ? ' est.' : ''} · Tier: {latestRewrite.tier}
                  {latestRewrite.contextCompacted ? ' · Context compacted' : ''}
                </span>
                <Button variant="ink" onClick={() => copyRewritten(latestRewrite.rewrittenPrompt)}>
                  Copy prompt
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-muted">
              Run a rewrite on the left to inspect the transformed instruction, latency, and token usage.
            </p>
          )}
        </section>

        <Card className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl leading-7">Conversation transcript</h2>
            {conversationId && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="accent">
                  {turnCount} {turnCount === 1 ? 'turn' : 'turns'}
                </Badge>
                <Badge>
                  {messageCount} {messageCount === 1 ? 'message' : 'messages'}
                </Badge>
                {latestRewrite?.contextCompacted && <Badge tone="success">Compacted</Badge>}
              </div>
            )}
          </div>

          {conversationId && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface-sunken px-3 py-2 text-xs">
              <span className="min-w-0 text-fg-muted">
                Thread: <code className="font-mono break-all text-fg select-text">{conversationId}</code>
              </span>
              <div className="flex flex-wrap gap-1">
                <TextButton size="xs" disabled={mutatingThread !== null} onClick={handleResetHistory}>
                  {mutatingThread === 'reset' ? 'Resetting…' : 'Reset history'}
                </TextButton>
                <TextButton size="xs" tone="danger" disabled={mutatingThread !== null} onClick={handleDeleteThread}>
                  {mutatingThread === 'delete' ? 'Deleting…' : 'Delete thread'}
                </TextButton>
              </div>
            </div>
          )}

          {transcript.length === 0 ? (
            <p className="mt-4 text-sm text-fg-muted">
              {conversationId
                ? 'This conversation has no messages yet. Send a prompt to begin.'
                : 'No active conversation yet. Your first rewrite will start a stateful thread.'}
            </p>
          ) : (
            <ol className="mt-4 flex flex-col gap-3">
              {transcript.map((msg) => (
                <li
                  key={`${msg.id}-${msg.seq}`}
                  className={`flex min-w-0 flex-col gap-2 rounded-md border p-3 ${
                    msg.role === 'user' ? 'border-line bg-surface-sunken' : 'border-line-strong bg-surface-raised/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={msg.role === 'user' ? 'accent' : 'neutral'}>
                      {msg.role === 'user' ? 'User' : 'Assistant'}
                    </Badge>
                    <span className="text-xs text-fg-subtle">#{msg.seq}</span>
                  </div>

                  <p className="text-sm break-words whitespace-pre-wrap text-fg">{msg.content}</p>

                  {msg.rewrittenContent && (
                    <div className="rounded-sm border border-line bg-surface p-2.5">
                      <p className="text-xs font-medium text-fg-subtle">Rewritten instruction</p>
                      <p className="mt-1 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-fg-muted">
                        {msg.rewrittenContent}
                      </p>
                    </div>
                  )}

                  {msg.context && (
                    <pre className="overflow-x-auto rounded-sm border border-line bg-surface px-2.5 py-2 font-mono text-xs text-fg-subtle">
                      context: {JSON.stringify(msg.context)}
                    </pre>
                  )}

                  {msg.metadata && (
                    <pre className="overflow-x-auto rounded-sm border border-line bg-surface px-2.5 py-2 font-mono text-xs text-fg-subtle">
                      metadata: {JSON.stringify(msg.metadata)}
                    </pre>
                  )}
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  )
}
