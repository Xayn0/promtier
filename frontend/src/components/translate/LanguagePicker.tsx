import Badge from '../ui/Badge.tsx'

// Anything shown as a language choice: the entries of content/languages.ts, plus English in Hybrid.
export interface PickerLanguage {
  code: string
  name: string
  nativeName: string
  dir: 'ltr' | 'rtl'
  available: boolean
}

interface LanguagePickerProps {
  legend: string
  name: string // the radio group's name; must be unique on the page
  options: PickerLanguage[]
  value: string
  onChange: (code: string) => void
}

// Language choice as radio buttons. Unavailable languages are listed but disabled ("Coming soon").
// Used by "Your language" and Hybrid.
export default function LanguagePicker({ legend, name, options, value, onChange }: LanguagePickerProps) {
  return (
    // A fieldset groups related controls; its legend is read out as the group's name.
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium text-fg">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.code}
            className={`flex min-h-control items-center gap-2 rounded-option border px-4 text-sm ${
              !option.available
                ? 'cursor-not-allowed border-line text-fg-subtle'
                : option.code === value
                  ? 'border-accent bg-selected text-fg'
                  : 'cursor-pointer border-line-strong text-fg-muted hover:text-fg'
            }`}
          >
            <input
              type="radio"
              name={name}
              value={option.code}
              checked={option.code === value}
              disabled={!option.available}
              onChange={() => onChange(option.code)}
              className="accent-accent"
            />
            <span>
              {option.name}
              {option.nativeName !== option.name && (
                <>
                  {' '}
                  <span lang={option.code} dir={option.dir} className="text-fg-subtle">
                    ({option.nativeName})
                  </span>
                </>
              )}
            </span>
            {!option.available && <Badge>Coming soon</Badge>}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
