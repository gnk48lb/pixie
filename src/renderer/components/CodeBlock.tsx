import { useState } from 'react'
import { useHighlight } from '../highlight.ts'
import { reportError } from '../store.ts'
import { CheckIcon, CopyIcon } from './icons.tsx'

/** The text of code with syntax colors where the language is known. */
export function Highlighted({ code, lang }: { code: string; lang: string | undefined }) {
  const tokens = useHighlight(code, lang)
  if (!tokens) return <>{code}</>
  return (
    <>
      {tokens.map((line, at) => (
        <span key={at}>
          {at > 0 && '\n'}
          {line.map((token, index) => (
            <span key={index} style={{ color: token.color }}>
              {token.content}
            </span>
          ))}
        </span>
      ))}
    </>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }, reportError)
  }
  return (
    <button
      aria-label="Copy code"
      title="Copy"
      onClick={copy}
      className="flex size-6 items-center justify-center rounded-md text-faint hover:bg-hover hover:text-fg"
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </button>
  )
}

/** A fenced block in a reply. While it is still streaming it stays plain: colors would be redone constantly. */
export function CodeBlock({ code, lang, live }: { code: string; lang: string | undefined; live: boolean }) {
  return (
    <div className="mb-3 overflow-hidden rounded-[10px] border border-[#2f2f2d] bg-sunken">
      <div className="flex h-8 items-center justify-between pr-1.5 pl-3 text-[12.5px] text-faint">
        <span>{lang ?? ''}</span>
        <CopyButton text={code} />
      </div>
      <pre className="code overflow-x-auto px-3 pb-2.5">
        <code>{live ? code : <Highlighted code={code} lang={lang} />}</code>
      </pre>
    </div>
  )
}
