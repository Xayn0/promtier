import { useCallback, useEffect, useState, type FormEvent } from 'react'
import * as devApi from '../api/devClient.ts'
import { describeError } from '../content/errors.ts'
import { useAuth } from '../hooks/useAuth.ts'
import type { ApiKey, ApiKeyCreate, Profile, ProfileCreate, ProfileUpdate } from '../types.ts'
import { useToast } from '../components/toast/useToast.ts'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import Input from '../components/ui/Input.tsx'
import Tabs, { type TabItem } from '../components/ui/Tabs.tsx'
import ApiKeysTab from './ApiKeysTab.tsx'
import PlaygroundTab from './PlaygroundTab.tsx'
import ProfilesTab from './ProfilesTab.tsx'

type AuthTab = 'signin' | 'signup'
type ConsoleTab = 'profiles' | 'keys' | 'playground'

const AUTH_TABS: TabItem<AuthTab>[] = [
  { id: 'signin', label: 'Sign in' },
  { id: 'signup', label: 'Create account' },
]

const CONSOLE_TABS: TabItem<ConsoleTab>[] = [
  { id: 'profiles', label: 'Profiles' },
  { id: 'keys', label: 'API keys' },
  { id: 'playground', label: 'Playground' },
]

interface DevelopersPageProps {
  onBack?: () => void
}

export default function DevelopersPage({ onBack }: DevelopersPageProps) {
  const toast = useToast()
  const { user, signIn, signUp, signOut, withAuth } = useAuth()

  const [authTab, setAuthTab] = useState<AuthTab>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  const [apiBaseUrl, setApiBaseUrl] = useState(() => window.location.origin)
  const [activeTab, setActiveTab] = useState<ConsoleTab>('profiles')
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [keys, setKeys] = useState<ApiKey[]>([])
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null)
  const [reloading, setReloading] = useState(false)
  const [dataError, setDataError] = useState<string | null>(null)
  const [playgroundProfileId, setPlaygroundProfileId] = useState('')
  const dataLoading = reloading || Boolean(user && loadedUserId !== user.id && !dataError)

  useEffect(() => {
    const controller = new AbortController()
    devApi
      .getHealth(controller.signal)
      .then((health) => {
        if (health.apiBaseUrl) setApiBaseUrl(health.apiBaseUrl)
      })
      .catch(() => {
        // Fallback to window.location.origin when /api/health omits apiBaseUrl or fails.
      })
    return () => controller.abort()
  }, [])

  const fetchWorkspace = useCallback(
    async (userId: string) => {
      const [loadedProfiles, loadedKeys] = await Promise.all([
        withAuth((token) => devApi.listProfiles(token)),
        withAuth((token) => devApi.listApiKeys(token)),
      ])
      return { userId, loadedProfiles, loadedKeys }
    },
    [withAuth],
  )

  const reloadWorkspace = useCallback(async () => {
    if (!user) return
    setReloading(true)
    setDataError(null)
    try {
      const { userId, loadedProfiles, loadedKeys } = await fetchWorkspace(user.id)
      setProfiles(loadedProfiles)
      setKeys(loadedKeys)
      setLoadedUserId(userId)
      setPlaygroundProfileId((prev) =>
        loadedProfiles.some((p) => p.id === prev) ? prev : (loadedProfiles[0]?.id ?? ''),
      )
    } catch (err) {
      const described = describeError(err)
      setDataError(`${described.title}. ${described.message}`)
    } finally {
      setReloading(false)
    }
  }, [fetchWorkspace, user])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    fetchWorkspace(user.id)
      .then(({ userId, loadedProfiles, loadedKeys }) => {
        if (cancelled) return
        setProfiles(loadedProfiles)
        setKeys(loadedKeys)
        setLoadedUserId(userId)
        setDataError(null)
        setPlaygroundProfileId((prev) =>
          loadedProfiles.some((p) => p.id === prev) ? prev : (loadedProfiles[0]?.id ?? ''),
        )
      })
      .catch((err) => {
        if (cancelled) return
        const described = describeError(err)
        setDataError(`${described.title}. ${described.message}`)
      })
    return () => {
      cancelled = true
    }
  }, [user, fetchWorkspace])

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmedEmail = email.trim()
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setAuthError('Enter a valid email address.')
      return
    }
    if (password.length < 8) {
      setAuthError('Password must be at least 8 characters.')
      return
    }

    setAuthLoading(true)
    setAuthError(null)
    try {
      if (authTab === 'signin') {
        await signIn({ email: trimmedEmail, password })
        toast.success('Signed in')
      } else {
        await signUp({ email: trimmedEmail, password })
        toast.success('Developer account created')
      }
      setPassword('')
    } catch (err) {
      const described = describeError(err)
      setAuthError(described.message)
    } finally {
      setAuthLoading(false)
    }
  }

  async function handleSignOut() {
    await signOut()
    setProfiles([])
    setKeys([])
    setLoadedUserId(null)
    setDataError(null)
    setPlaygroundProfileId('')
    setActiveTab('profiles')
    toast.info('Signed out')
  }

  async function handleCreateProfile(data: ProfileCreate) {
    const created = await withAuth((token) => devApi.createProfile(token, data))
    setProfiles((prev) => [created, ...prev])
    setPlaygroundProfileId((prev) => prev || created.id)
    return created
  }

  async function handleUpdateProfile(id: string, data: ProfileUpdate) {
    const updated = await withAuth((token) => devApi.updateProfile(token, id, data))
    setProfiles((prev) => prev.map((p) => (p.id === id ? updated : p)))
    return updated
  }

  async function handleDeleteProfile(id: string) {
    await withAuth((token) => devApi.deleteProfile(token, id))
    setProfiles((prev) => prev.filter((p) => p.id !== id))
    // Deleting a profile revokes any keys pinned to it on the backend; refresh keys to stay in sync.
    try {
      const refreshedKeys = await withAuth((token) => devApi.listApiKeys(token))
      setKeys(refreshedKeys)
    } catch {
      // Ignore secondary refresh error; user can reload.
    }
  }

  async function handleCreateKey(data: ApiKeyCreate) {
    const created = await withAuth((token) => devApi.createApiKey(token, data))
    const { apiKey: _secret, ...keyRecord } = created
    setKeys((prev) => [keyRecord, ...prev])
    return created
  }

  async function handleRotateKey(id: string) {
    const rotated = await withAuth((token) => devApi.rotateApiKey(token, id))
    const refreshed = await withAuth((token) => devApi.listApiKeys(token))
    setKeys(refreshed)
    return rotated
  }

  async function handleRevokeKey(id: string) {
    await withAuth((token) => devApi.revokeApiKey(token, id))
    setKeys((prev) => prev.map((k) => (k.id === id ? { ...k, revokedAt: k.revokedAt ?? new Date().toISOString() } : k)))
  }

  function openInPlayground(profileId: string) {
    setPlaygroundProfileId(profileId)
    setActiveTab('playground')
  }

  const sampleProfileId = profiles[0]?.id ?? 'prof_your_profile_id'
  const curlSnippet = [
    `curl -X POST "${apiBaseUrl}/api/v1/rewrite" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -H "X-API-Key: pmt_live_your_key" \\`,
    `  -d '{"profileId":"${sampleProfileId}","prompt":"Make the header shorter"}'`,
  ].join('\n')

  async function copyCurl() {
    try {
      await navigator.clipboard.writeText(curlSnippet)
      toast.success('cURL snippet copied')
    } catch {
      toast.error("Couldn't copy. Select the snippet and copy it manually.")
    }
  }

  return (
    <main
      id="main"
      tabIndex={-1}
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-8 focus:outline-none sm:px-6 sm:py-12"
    >
      {!user ? (
        <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="text-[30px] leading-9 sm:text-[40px] sm:leading-[46px]">Developer Console</h1>
            <p className="text-fg-muted">
              Create prompt profiles, issue server-side API keys, and test multi-turn prompt rewriting for your app.
            </p>
          </div>

          <Card>
            <Tabs
              label="Account access"
              items={AUTH_TABS}
              value={authTab}
              onChange={(next) => {
                setAuthTab(next)
                setAuthError(null)
              }}
              idPrefix="dev-auth"
              columnsClassName="grid-cols-2"
            />

            <div role="tabpanel" id="dev-auth-panel" aria-labelledby={`dev-auth-tab-${authTab}`} className="mt-5">
              <h2 className="text-xl leading-7">
                {authTab === 'signin' ? 'Sign in to your account' : 'Create a developer account'}
              </h2>

              <form onSubmit={handleAuthSubmit} className="mt-4 flex flex-col gap-4" noValidate>
                <Input
                  label="Email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  required
                />

                <Input
                  label="Password"
                  type="password"
                  autoComplete={authTab === 'signin' ? 'current-password' : 'new-password'}
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  hint="Minimum 8 characters."
                  required
                />

                {authError && (
                  <p
                    role="alert"
                    className="rounded-md border border-danger/40 bg-surface-sunken px-3 py-2 text-sm text-danger"
                  >
                    {authError}
                  </p>
                )}

                <Button type="submit" loading={authLoading} className="mt-1 w-full">
                  {authTab === 'signin' ? 'Sign in' : 'Create account'}
                </Button>
              </form>
            </div>
          </Card>

          <div className="flex flex-col items-start gap-2 rounded-lg border border-line bg-surface-sunken p-4 text-sm text-fg-muted">
            <p>
              Just want to write a prompt? Regular Promtier users never need an account — the main prompt app works
              anonymously with zero sign-in.
            </p>
            {onBack && (
              <Button variant="ghost" onClick={onBack} className="px-3 text-sm text-fg">
                Back to Prompt app
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-[30px] leading-9 sm:text-[38px] sm:leading-[44px]">Developer Console</h1>
              <p className="mt-1 text-sm break-all text-fg-muted">Signed in as {user.email}</p>
            </div>
            <Button variant="secondary" onClick={handleSignOut}>
              Sign out
            </Button>
          </div>

          <Card className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg leading-7">Quickstart</h2>
              <Button variant="secondary" onClick={copyCurl} className="px-3 text-sm">
                Copy cURL
              </Button>
            </div>

            <div className="mt-3 grid gap-3 text-xs text-fg-muted sm:grid-cols-2">
              <div className="min-w-0 rounded-md border border-line bg-surface-sunken px-3 py-2">
                <span className="text-fg-subtle">API base URL</span>
                <code className="mt-1 block font-mono break-all text-fg select-text">{apiBaseUrl}</code>
              </div>
              <div className="min-w-0 rounded-md border border-line bg-surface-sunken px-3 py-2">
                <span className="text-fg-subtle">Authentication header</span>
                <code className="mt-1 block font-mono break-all text-fg">X-API-Key: pmt_live_…</code>
              </div>
            </div>

            <pre className="mt-3 overflow-x-auto rounded-md border border-line bg-surface-sunken p-3 font-mono text-xs leading-5 text-fg-muted select-text">
              {curlSnippet}
            </pre>
          </Card>

          {dataError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/40 bg-surface px-4 py-3 text-sm text-danger"
            >
              <span>{dataError}</span>
              <Button variant="secondary" onClick={() => void reloadWorkspace()} className="px-3 text-sm">
                Retry
              </Button>
            </div>
          )}

          <div className="flex min-w-0 flex-col gap-5">
            <Tabs
              label="Developer console sections"
              items={CONSOLE_TABS}
              value={activeTab}
              onChange={setActiveTab}
              idPrefix="dev-console"
              columnsClassName="grid-cols-3"
            />

            <div
              role="tabpanel"
              id="dev-console-panel"
              aria-labelledby={`dev-console-tab-${activeTab}`}
              className="min-w-0"
            >
              {activeTab === 'profiles' && (
                <ProfilesTab
                  profiles={profiles}
                  loading={dataLoading}
                  onCreate={handleCreateProfile}
                  onUpdate={handleUpdateProfile}
                  onDelete={handleDeleteProfile}
                  onUseInPlayground={openInPlayground}
                />
              )}
              {activeTab === 'keys' && (
                <ApiKeysTab
                  keys={keys}
                  profiles={profiles}
                  loading={dataLoading}
                  onCreate={handleCreateKey}
                  onRotate={handleRotateKey}
                  onRevoke={handleRevokeKey}
                />
              )}
              {activeTab === 'playground' && (
                <PlaygroundTab
                  profiles={profiles}
                  selectedProfileId={playgroundProfileId}
                  onSelectProfileId={setPlaygroundProfileId}
                  withAuth={withAuth}
                />
              )}
            </div>
          </div>
        </>
      )}
    </main>
  )
}
