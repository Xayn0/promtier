// Mirror of api/schemas.py: change both together.
// The backend's JSON is camelCase (see CamelModel there), so these names match it exactly.

// The list exists at runtime (useModeParam checks ?mode= against it); `as const` keeps the exact
// strings, and Mode is the union of them: 'text' | 'mcq' | 'native' | 'hybrid'.
export const MODES = ['text', 'mcq', 'native', 'hybrid'] as const
export type Mode = (typeof MODES)[number]
// Only German for now; 'ar' (Arabic) comes later.
export type Language = 'de'

// The plan's cap on answered questions in one chain.
export const MAX_HISTORY = 25

// Length limits, the same as Text4000 and Text500 in api/schemas.py.
export const TEXT_MAX = 4000
export const GOAL_MAX = 500

export interface Option {
  id: string
  label: string
}

export interface Question {
  id: string
  type: 'single' | 'multi' | 'text' | 'yesno'
  text: string
  // 0-8 options; required for single/multi.
  options: Option[]
  allowOther: boolean
  // Set by the AI on the final question it needs: once it's answered, the app generates the prompt
  // straight away instead of asking /next-question again (one AI call fewer). Default false.
  isLast?: boolean
}

export interface Answer {
  // For yesno questions: ['yes'] or ['no'].
  optionIds: string[]
  otherText?: string | null
  text?: string | null
}

export interface QAItem {
  question: Question
  answer: Answer
}

// POST /api/generate. Per mode: text/hybrid need text; mcq needs goal; native needs text + language.
export interface GenerateRequest {
  mode: Mode
  text?: string // max 4000 characters
  goal?: string // max 500 characters
  history?: QAItem[] // max 25 items
  // Native mode: the language the user ORIGINALLY wrote in. `text` is then the English version
  // (from /translate, checked and maybe edited by the user); /generate never translates.
  language?: Language
}

export interface GenerateResponse {
  prompt: string
}

// POST /api/next-question. Per mode: mcq needs goal; hybrid needs contextText (the user's own
// description, in English), and the AI only asks about what it leaves out.
export interface NextQuestionRequest {
  mode: 'mcq' | 'hybrid'
  goal?: string
  contextText?: string
  history?: QAItem[]
}

// A discriminated union: check `done` and TypeScript knows whether `question` exists.
export type NextQuestionResponse = { done: false; question: Question } | { done: true }

// POST /api/translate
export interface TranslateRequest {
  text: string
  language: Language
}

export interface TranslateResponse {
  english: string
}

// The error body every endpoint returns on failure (api/errors.py). `code` is one of: validation
// (422), payload_too_large (413), rate_limited (429, with a Retry-After header), missing_key
// (503), upstream (502), internal (500).
export interface ApiErrorBody {
  error: {
    code: string
    message: string
    details?: { field: string; message: string }[]
  }
}

// ---------------------------------------------------------------------------
// Promtier 2.0 Developer Console & Auth contracts (/api/health, /api/auth/*, /api/dev/*)
// ---------------------------------------------------------------------------

export const OUTPUT_MODES = ['instruction', 'structured_prompt'] as const
export type OutputMode = (typeof OUTPUT_MODES)[number]

export const LANGUAGE_MODES = ['preserve', 'english', 'guideline'] as const
export type LanguageMode = (typeof LANGUAGE_MODES)[number]

export const QUALITY_TIERS = ['fast', 'balanced', 'quality'] as const
export type QualityTier = (typeof QUALITY_TIERS)[number]

export type MessageRole = 'user' | 'assistant'

export interface HealthResponse {
  status: string
  version?: string
  storage?: string
  auth?: string
  provider?: string
  model?: string
  apiBaseUrl?: string
}

export interface AuthCredentials {
  email: string
  password: string
}

export interface AuthUser {
  id: string
  email: string
}

export interface AuthSession {
  accessToken: string
  refreshToken: string
  expiresIn: number
  user: AuthUser
}

export interface ProfileCreate {
  name: string
  description: string
  guideline: string
  outputMode: OutputMode
  languageMode: LanguageMode
  defaultTier: QualityTier
  maxContextTokens: number
}

export type ProfileUpdate = Partial<ProfileCreate>

export interface Profile extends ProfileCreate {
  id: string
  createdAt: string
  updatedAt: string
}

export interface ApiKeyCreate {
  name: string
  profileId: string | null
  rateLimitPerMinute: number
}

export interface ApiKey {
  id: string
  name: string
  profileId: string | null
  keyPrefix: string
  rateLimitPerMinute: number
  lastUsedAt: string | null
  revokedAt: string | null
  createdAt: string
}

export interface ApiKeySecret extends ApiKey {
  apiKey: string
}

export interface ConversationMessage {
  id: string
  seq: number
  role: MessageRole
  content: string
  rewrittenContent?: string | null
  context?: Record<string, unknown> | null
  metadata?: Record<string, unknown> | null
  tokenEst: number
  createdAt: string
}

export interface ConversationSummary {
  id: string
  profileId: string
  externalId?: string | null
  title?: string | null
  turnCount: number
  messageCount: number
  totalTokensEst: number
  summaryThroughSeq: number
  hasSummary: boolean
  createdAt: string
  updatedAt: string
}

export interface ConversationDetail extends ConversationSummary {
  summary?: string | null
  messages: ConversationMessage[]
}

export interface DeleteConversationResponse {
  conversationId: string
  deleted: boolean
  reset: boolean
}

export interface PlaygroundRewriteRequest {
  prompt: string
  profileId?: string | null
  conversationId?: string | null
  context?: Record<string, unknown> | null
  tier?: QualityTier | null
  persist?: boolean
}

export interface UsageMeta {
  promptTokens?: number | null
  completionTokens?: number | null
  totalTokens?: number | null
  estimatedInputTokens: number
}

export interface RewriteResponse {
  rewrittenPrompt: string
  conversationId: string | null
  externalId?: string | null
  profileId: string
  turnCount: number
  messageCount: number
  tier: QualityTier
  provider: string
  model: string
  contextCompacted: boolean
  usage: UsageMeta
  requestId: string
  latencyMs: number
}

export interface AppendMessageRequest {
  role: MessageRole
  content: string
  metadata?: Record<string, unknown> | null
}

export interface AppendMessagesResponse {
  conversationId: string
  appendedCount: number
  turnCount: number
  messageCount: number
  totalTokensEst: number
  messages: ConversationMessage[]
}
