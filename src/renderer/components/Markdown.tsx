/**
 * Model output as Markdown. It is untrusted: raw HTML stays text, images are never fetched, and only
 * web links can be followed, in the system browser.
 */
import { isValidElement, memo, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { reportError } from '../store.ts'
import { CodeBlock } from './CodeBlock.tsx'

const isWeb = (url: string | undefined): url is string => /^https?:\/\//i.test(url ?? '')

function WebLink({ href, children }: { href: string; children: ReactNode }) {
  const open = (event: React.MouseEvent) => {
    event.preventDefault()
    void window.pincers.openExternal(href).catch(reportError)
  }
  return (
    <a href={href} title={href} onClick={open} onAuxClick={(event) => event.preventDefault()} className="text-link underline underline-offset-3">
      {children}
    </a>
  )
}

function components(live: boolean): Components {
  return {
    a: ({ href, children }) =>
      isWeb(href) ? <WebLink href={href}>{children}</WebLink> : <span title={href}>{children}</span>,
    img: ({ src, alt }) => {
      const label = alt || 'image'
      return isWeb(src as string | undefined) ? <WebLink href={src as string}>{label}</WebLink> : <span>[{label}]</span>
    },
    pre: ({ children }) => {
      if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) return <pre>{children}</pre>
      const lang = /language-([^\s]+)/.exec(children.props.className ?? '')?.[1]
      return <CodeBlock code={String(children.props.children ?? '').replace(/\n$/, '')} lang={lang} live={live} />
    },
  }
}

const liveComponents = components(true)
const doneComponents = components(false)

export const Markdown = memo(function Markdown({ text, live = false }: { text: string; live?: boolean }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={live ? liveComponents : doneComponents}>
        {text}
      </ReactMarkdown>
    </div>
  )
})
