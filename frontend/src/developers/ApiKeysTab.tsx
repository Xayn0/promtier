import { useId, useState, type FormEvent } from 'react'
import { describeError } from '../content/errors.ts'
import type { ApiKey, ApiKeyCreate, ApiKeySecret, Profile } from '../types.ts'
import { useToast } from '../components/toast/useToast.ts'
import Badge from '../components/ui/Badge.tsx'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import Input from '../components/ui/Input.tsx'
import Skeleton from '../components/ui/Skeleton.tsx'
import TextButton from '../components/ui/TextButton.tsx'

interface ApiKeysTabProps {
  keys: ApiKey[]
  profiles: Profile[]
  loading: boolean
  onCreate: (data: ApiKeyCreate) => Promise<ApiKeySecret>
  onRotate: (id: string) => Promise<ApiKeySecret>
  onRevoke: (id: string) => Promise<void>
}

const SELECT_CLASS =
  'min-h-control w-full rounded-md border border-line-input bg-surface-sunken px-3 text-base text-fg focus:border-accent focus:outline-none sm:text-[15px]'

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Never used'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString()
}

export default function ApiKeysTab({ keys, profiles, loading, onCreate, onRotate, onRevoke }: ApiKeysTabProps) {
  const toast = useToast()
  const profileSelectId = useId()

  const [name, setName] = useState('')
  const [profileId, setProfileId] = useState('')
  const [rateLimitInput, setRateLimitInput] = useState('60')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [revealedKey, setRevealedKey] = useState<ApiKeySecret | null>(null)
  const [rotatingId, setRotatingId] = useState<string | null>(null)
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null)
  const [revokingId, setRevokingId] = useState<string | null>(null)

  const profileNameById = new Map(profiles.map((p) => [p.id, p.name]))

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    const parsedLimit = Number(rateLimitInput)

    if (!trimmed) {
      setFormError('Give this API key a name.')
      return
    }
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 10_000) {
      setFormError('Rate limit must be a whole number between 1 and 10,000 requests per minute.')
      return
    }

    setCreating(true)
    setFormError(null)
    try {
      const secret = await onCreate({
        name: trimmed,
        profileId: profileId || null,
        rateLimitPerMinute: parsedLimit,
      })
      setRevealedKey(secret)
      setName('')
      setProfileId('')
      setRateLimitInput('60')
      toast.success('API key created')
    } catch (err) {
      const described = describeError(err)
      setFormError(described.message)
      toast.error(`${described.title}. ${described.message}`)
    } finally {
      setCreating(false)
    }
  }

  async function handleRotate(id: string) {
    setRotatingId(id)
    try {
      const secret = await onRotate(id)
      setRevealedKey(secret)
      setConfirmRevokeId(null)
      toast.success('API key rotated')
    } catch (err) {
      const described = describeError(err)
      toast.error(`${described.title}. ${described.message}`)
    } finally {
      setRotatingId(null)
    }
  }

  async function handleRevoke(id: string) {
    setRevokingId(id)
    try {
      await onRevoke(id)
      setConfirmRevokeId(null)
      toast.success('API key revoked')
    } catch (err) {
      const described = describeError(err)
      toast.error(`${described.title}. ${described.message}`)
    } finally {
      setRevokingId(null)
    }
  }

  async function copySecret(secret: string) {
    try {
      await navigator.clipboard.writeText(secret)
      toast.success('API key copied')
    } catch {
      toast.error("Couldn't copy. Select the API key and copy it manually.")
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {revealedKey && (
        <section
          role="region"
          aria-label="New API key"
          className="flex flex-col gap-4 rounded-lg border border-paper-line bg-paper p-4 text-ink sm:p-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl leading-7 text-ink">New API key: {revealedKey.name}</h2>
            <span className="text-xs font-medium text-ink-muted">Shown once — store it on your server only</span>
          </div>

          <p className="text-sm text-ink-muted">
            Copy this key now and store it in your backend environment variables. Promtier hashes API keys and cannot
            display this secret again.
          </p>

          <div className="rounded-md border border-paper-line-strong bg-paper px-3 py-3">
            <code className="block font-mono text-sm break-all text-ink select-text">{revealedKey.apiKey}</code>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button variant="ink" onClick={() => copySecret(revealedKey.apiKey)}>
              Copy key
            </Button>
            <Button variant="paper-secondary" onClick={() => setRevealedKey(null)}>
              I saved it
            </Button>
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[0.95fr_1.25fr] lg:items-start">
        <Card className="min-w-0">
          <h2 className="text-xl leading-7">Create API key</h2>
          <form onSubmit={handleCreate} className="mt-5 flex flex-col gap-4" noValidate>
            <Input
              label="Key name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Production backend"
              maxLength={100}
              required
            />

            <div className="flex flex-col gap-2">
              <label htmlFor={profileSelectId} className="text-sm font-medium text-fg">
                Pinned profile (optional)
              </label>
              <select
                id={profileSelectId}
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">Any profile (pass profileId per request)</option>
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-fg-subtle">
                Pin a key to lock it to one profile so callers don&apos;t have to pass profileId.
              </p>
            </div>

            <Input
              label="Rate limit (requests / minute)"
              type="number"
              min={1}
              max={10000}
              value={rateLimitInput}
              onChange={(e) => setRateLimitInput(e.target.value)}
              hint="Per-key limit between 1 and 10,000 requests per minute."
            />

            {formError && (
              <p
                role="alert"
                className="rounded-md border border-danger/40 bg-surface-sunken px-3 py-2 text-sm text-danger"
              >
                {formError}
              </p>
            )}

            <div className="pt-1">
              <Button type="submit" loading={creating}>
                Create API key
              </Button>
            </div>
          </form>
        </Card>

        <Card className="min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-xl leading-7">Issued keys</h2>
            <span className="text-xs text-fg-subtle">
              {keys.length} {keys.length === 1 ? 'key' : 'keys'}
            </span>
          </div>

          {loading && keys.length === 0 ? (
            <div className="mt-4 flex flex-col gap-3">
              <Skeleton className="w-6/12" />
              <Skeleton className="w-10/12" />
              <Skeleton className="w-8/12" />
            </div>
          ) : keys.length === 0 ? (
            <p className="mt-4 text-sm text-fg-muted">
              No API keys yet. Create a server-side key on the left to call <code>/api/v1/rewrite</code>.
            </p>
          ) : (
            <ul className="mt-4 flex flex-col gap-3">
              {keys.map((item) => {
                const active = item.revokedAt === null
                const confirming = confirmRevokeId === item.id
                const pinnedLabel = item.profileId
                  ? (profileNameById.get(item.profileId) ?? item.profileId)
                  : 'Any profile'

                return (
                  <li
                    key={item.id}
                    className="flex min-w-0 flex-col gap-3 rounded-md border border-line bg-surface-sunken p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h3 className="text-base leading-6 text-fg">{item.name}</h3>
                        <Badge tone={active ? 'success' : 'danger'}>{active ? 'Active' : 'Revoked'}</Badge>
                      </div>
                      <code className="font-mono text-xs break-all text-fg-muted">{item.keyPrefix}…</code>
                    </div>

                    <dl className="grid gap-2 text-xs text-fg-muted sm:grid-cols-3">
                      <div className="min-w-0">
                        <dt className="text-fg-subtle">Profile</dt>
                        <dd className="mt-0.5 truncate text-fg">{pinnedLabel}</dd>
                      </div>
                      <div>
                        <dt className="text-fg-subtle">Rate limit</dt>
                        <dd className="mt-0.5 text-fg">{item.rateLimitPerMinute} req/min</dd>
                      </div>
                      <div>
                        <dt className="text-fg-subtle">Last used</dt>
                        <dd className="mt-0.5 text-fg">{formatTimestamp(item.lastUsedAt)}</dd>
                      </div>
                    </dl>

                    {active && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="secondary"
                          loading={rotatingId === item.id}
                          onClick={() => handleRotate(item.id)}
                          className="px-3 text-sm"
                        >
                          Rotate
                        </Button>
                        {!confirming && (
                          <TextButton tone="danger" onClick={() => setConfirmRevokeId(item.id)}>
                            Revoke
                          </TextButton>
                        )}
                      </div>
                    )}

                    {confirming && (
                      <div
                        role="alert"
                        className="flex flex-col gap-3 rounded-md border border-danger/40 bg-surface p-3 text-xs"
                      >
                        <p className="text-danger">Revoke this API key immediately? Requests using it will fail.</p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            loading={revokingId === item.id}
                            onClick={() => handleRevoke(item.id)}
                            className="border-danger text-danger hover:bg-surface-raised"
                          >
                            Confirm revoke
                          </Button>
                          <Button
                            variant="ghost"
                            disabled={revokingId === item.id}
                            onClick={() => setConfirmRevokeId(null)}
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
    </div>
  )
}
