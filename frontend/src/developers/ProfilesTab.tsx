import { useId, useState, type FormEvent } from 'react'
import { describeError } from '../content/errors.ts'
import type { LanguageMode, OutputMode, Profile, ProfileCreate, ProfileUpdate, QualityTier } from '../types.ts'
import { useToast } from '../components/toast/useToast.ts'
import Badge from '../components/ui/Badge.tsx'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import Input from '../components/ui/Input.tsx'
import Skeleton from '../components/ui/Skeleton.tsx'
import TextButton from '../components/ui/TextButton.tsx'
import Textarea from '../components/ui/Textarea.tsx'

interface ProfilesTabProps {
  profiles: Profile[]
  loading: boolean
  onCreate: (data: ProfileCreate) => Promise<Profile>
  onUpdate: (id: string, data: ProfileUpdate) => Promise<Profile>
  onDelete: (id: string) => Promise<void>
  onUseInPlayground: (profileId: string) => void
}

const INNKI_STARTER: ProfileCreate = {
  name: 'InnKI App Refiner',
  description: 'Refines short user requests into clear, context-aware instructions for an interactive AI canvas app.',
  guideline: [
    'Rewrite the user message into a single, clear instruction for the downstream app assistant.',
    'Preserve the user’s original language, intent, and tone without adding unrelated requirements.',
    'Resolve short follow-ups (such as "make it shorter" or "move that button") using the recent conversation turns and runtime canvas context.',
    'Keep the output concise, unambiguous, and directly executable.',
  ].join('\n'),
  outputMode: 'instruction',
  languageMode: 'preserve',
  defaultTier: 'balanced',
  maxContextTokens: 128_000,
}

const EMPTY_FORM: ProfileCreate = {
  name: '',
  description: '',
  guideline: '',
  outputMode: 'instruction',
  languageMode: 'preserve',
  defaultTier: 'balanced',
  maxContextTokens: 128_000,
}

const OUTPUT_MODE_LABELS: Record<OutputMode, string> = {
  instruction: 'Direct instruction',
  structured_prompt: 'Structured prompt',
}

const LANGUAGE_MODE_LABELS: Record<LanguageMode, string> = {
  preserve: 'Preserve user language',
  english: 'Always English',
  guideline: 'Follow guideline language',
}

const TIER_LABELS: Record<QualityTier, string> = {
  fast: 'Fast',
  balanced: 'Balanced',
  quality: 'Quality',
}

const SELECT_CLASS =
  'min-h-control w-full rounded-md border border-line-input bg-surface-sunken px-3 text-base text-fg focus:border-accent focus:outline-none sm:text-[15px]'

function formatContextBudget(tokens: number): string {
  return tokens >= 1000 ? `${Math.round(tokens / 1000)}k ctx` : `${tokens} ctx`
}

export default function ProfilesTab({
  profiles,
  loading,
  onCreate,
  onUpdate,
  onDelete,
  onUseInPlayground,
}: ProfilesTabProps) {
  const toast = useToast()
  const outputModeId = useId()
  const languageModeId = useId()
  const tierId = useId()

  const [form, setForm] = useState<ProfileCreate>(EMPTY_FORM)
  const [maxContextInput, setMaxContextInput] = useState('128000')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  function loadStarter() {
    setForm(INNKI_STARTER)
    setMaxContextInput(String(INNKI_STARTER.maxContextTokens))
    setFormError(null)
  }

  function startEdit(profile: Profile) {
    setEditingId(profile.id)
    setForm({
      name: profile.name,
      description: profile.description,
      guideline: profile.guideline,
      outputMode: profile.outputMode,
      languageMode: profile.languageMode,
      defaultTier: profile.defaultTier,
      maxContextTokens: profile.maxContextTokens,
    })
    setMaxContextInput(String(profile.maxContextTokens))
    setFormError(null)
  }

  function cancelEdit() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setMaxContextInput(String(EMPTY_FORM.maxContextTokens))
    setFormError(null)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const name = form.name.trim()
    const guideline = form.guideline.trim()
    const parsedTokens = Number(maxContextInput)

    if (!name) {
      setFormError('Give this profile a name.')
      return
    }
    if (!guideline) {
      setFormError('Add a rewriting guideline for this profile.')
      return
    }
    if (!Number.isInteger(parsedTokens) || parsedTokens < 4_000 || parsedTokens > 1_000_000) {
      setFormError('Max context tokens must be a whole number between 4,000 and 1,000,000.')
      return
    }

    const payload: ProfileCreate = {
      ...form,
      name,
      description: form.description.trim(),
      guideline,
      maxContextTokens: parsedTokens,
    }

    setSaving(true)
    setFormError(null)
    try {
      if (editingId) {
        await onUpdate(editingId, payload)
        toast.success('Profile updated')
      } else {
        await onCreate(payload)
        toast.success('Profile created')
      }
      cancelEdit()
    } catch (err) {
      const described = describeError(err)
      setFormError(described.message)
      toast.error(`${described.title}. ${described.message}`)
    } finally {
      setSaving(false)
    }
  }

  async function copyProfileId(id: string) {
    try {
      await navigator.clipboard.writeText(id)
      toast.success('Profile ID copied')
    } catch {
      toast.error("Couldn't copy. Select the profile ID and copy it manually.")
    }
  }

  async function confirmDelete(id: string) {
    setDeletingId(id)
    try {
      await onDelete(id)
      if (editingId === id) cancelEdit()
      setConfirmDeleteId(null)
      toast.success('Profile deleted')
    } catch (err) {
      const described = describeError(err)
      toast.error(`${described.title}. ${described.message}`)
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr] lg:items-start">
      <Card className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl leading-7">{editingId ? 'Edit profile' : 'Create profile'}</h2>
          <Button variant="secondary" onClick={loadStarter} className="px-3 text-sm">
            Load InnKI-style starter
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4" noValidate>
          <Input
            label="Profile name"
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="e.g. InnKI App Refiner"
            maxLength={100}
            required
          />

          <Input
            label="Description (optional)"
            value={form.description}
            onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
            placeholder="What app or workflow uses this profile?"
            maxLength={500}
          />

          <Textarea
            label="Rewriting guideline"
            value={form.guideline}
            onChange={(e) => setForm((prev) => ({ ...prev, guideline: e.target.value }))}
            placeholder="Explain how Promtier should rewrite incoming user prompts for your app..."
            hint="Kept private on the server; never returned by public /api/v1/profiles endpoints."
            maxLength={32000}
            required
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label htmlFor={outputModeId} className="text-sm font-medium text-fg">
                Output mode
              </label>
              <select
                id={outputModeId}
                value={form.outputMode}
                onChange={(e) => setForm((prev) => ({ ...prev, outputMode: e.target.value as OutputMode }))}
                className={SELECT_CLASS}
              >
                <option value="instruction">{OUTPUT_MODE_LABELS.instruction}</option>
                <option value="structured_prompt">{OUTPUT_MODE_LABELS.structured_prompt}</option>
              </select>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor={languageModeId} className="text-sm font-medium text-fg">
                Language mode
              </label>
              <select
                id={languageModeId}
                value={form.languageMode}
                onChange={(e) => setForm((prev) => ({ ...prev, languageMode: e.target.value as LanguageMode }))}
                className={SELECT_CLASS}
              >
                <option value="preserve">{LANGUAGE_MODE_LABELS.preserve}</option>
                <option value="english">{LANGUAGE_MODE_LABELS.english}</option>
                <option value="guideline">{LANGUAGE_MODE_LABELS.guideline}</option>
              </select>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor={tierId} className="text-sm font-medium text-fg">
                Default tier
              </label>
              <select
                id={tierId}
                value={form.defaultTier}
                onChange={(e) => setForm((prev) => ({ ...prev, defaultTier: e.target.value as QualityTier }))}
                className={SELECT_CLASS}
              >
                <option value="fast">{TIER_LABELS.fast}</option>
                <option value="balanced">{TIER_LABELS.balanced}</option>
                <option value="quality">{TIER_LABELS.quality}</option>
              </select>
            </div>

            <Input
              label="Max context tokens"
              type="number"
              min={4000}
              max={1000000}
              step={1000}
              value={maxContextInput}
              onChange={(e) => setMaxContextInput(e.target.value)}
              hint="4,000 – 1,000,000 tokens before compaction."
            />
          </div>

          {formError && (
            <p
              role="alert"
              className="rounded-md border border-danger/40 bg-surface-sunken px-3 py-2 text-sm text-danger"
            >
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="submit" loading={saving}>
              {editingId ? 'Save changes' : 'Create profile'}
            </Button>
            {editingId && (
              <Button variant="secondary" onClick={cancelEdit} disabled={saving}>
                Cancel edit
              </Button>
            )}
          </div>
        </form>
      </Card>

      <Card className="min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-xl leading-7">Saved profiles</h2>
          <span className="text-xs text-fg-subtle">
            {profiles.length} {profiles.length === 1 ? 'profile' : 'profiles'}
          </span>
        </div>

        {loading && profiles.length === 0 ? (
          <div className="mt-4 flex flex-col gap-3">
            <Skeleton className="w-5/12" />
            <Skeleton className="w-11/12" />
            <Skeleton className="w-9/12" />
          </div>
        ) : profiles.length === 0 ? (
          <p className="mt-4 text-sm text-fg-muted">
            No profiles yet. Create one on the left or click &ldquo;Load InnKI-style starter&rdquo; to prefill a
            ready-to-test app refiner.
          </p>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
            {profiles.map((profile) => {
              const confirming = confirmDeleteId === profile.id
              return (
                <li
                  key={profile.id}
                  className="flex min-w-0 flex-col gap-3 rounded-md border border-line bg-surface-sunken p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base leading-6 text-fg">{profile.name}</h3>
                      {profile.description && <p className="mt-1 text-sm text-fg-muted">{profile.description}</p>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone="accent">{profile.defaultTier}</Badge>
                      <Badge>{profile.outputMode === 'instruction' ? 'Instruction' : 'Structured'}</Badge>
                      <Badge>{profile.languageMode}</Badge>
                      <Badge>{formatContextBudget(profile.maxContextTokens)}</Badge>
                    </div>
                  </div>

                  <p className="line-clamp-3 rounded-sm border border-line bg-surface px-3 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-fg-muted">
                    {profile.guideline}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-subtle">
                    <code className="min-w-0 font-mono break-all select-text">{profile.id}</code>
                    <div className="flex flex-wrap items-center gap-1">
                      <TextButton size="xs" onClick={() => copyProfileId(profile.id)}>
                        Copy ID
                      </TextButton>
                      <TextButton size="xs" onClick={() => startEdit(profile)}>
                        Edit
                      </TextButton>
                      <TextButton size="xs" onClick={() => onUseInPlayground(profile.id)}>
                        Playground
                      </TextButton>
                      {!confirming && (
                        <TextButton size="xs" tone="danger" onClick={() => setConfirmDeleteId(profile.id)}>
                          Delete
                        </TextButton>
                      )}
                    </div>
                  </div>

                  {confirming && (
                    <div
                      role="alert"
                      className="flex flex-col gap-3 rounded-md border border-danger/40 bg-surface p-3 text-xs"
                    >
                      <p className="text-danger">
                        Deleting this profile will revoke any API keys pinned to it and remove its stored conversations.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="secondary"
                          loading={deletingId === profile.id}
                          onClick={() => confirmDelete(profile.id)}
                          className="border-danger text-danger hover:bg-surface-raised"
                        >
                          Confirm delete
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={deletingId === profile.id}
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
