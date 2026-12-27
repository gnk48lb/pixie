/** Syntax colors for code blocks, loading each grammar the first time it is needed. */
import { useEffect, useState } from 'react'
import { createHighlighterCore, type HighlighterCore, type ThemedToken } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

const languages = {
  bash: () => import('@shikijs/langs/bash'),
  c: () => import('@shikijs/langs/c'),
  cpp: () => import('@shikijs/langs/cpp'),
  csharp: () => import('@shikijs/langs/csharp'),
  css: () => import('@shikijs/langs/css'),
  diff: () => import('@shikijs/langs/diff'),
  dockerfile: () => import('@shikijs/langs/dockerfile'),
  go: () => import('@shikijs/langs/go'),
  html: () => import('@shikijs/langs/html'),
  ini: () => import('@shikijs/langs/ini'),
  java: () => import('@shikijs/langs/java'),
  javascript: () => import('@shikijs/langs/javascript'),
  json: () => import('@shikijs/langs/json'),
  jsx: () => import('@shikijs/langs/jsx'),
  kotlin: () => import('@shikijs/langs/kotlin'),
  lua: () => import('@shikijs/langs/lua'),
  markdown: () => import('@shikijs/langs/markdown'),
  php: () => import('@shikijs/langs/php'),
  powershell: () => import('@shikijs/langs/powershell'),
  python: () => import('@shikijs/langs/python'),
  ruby: () => import('@shikijs/langs/ruby'),
  rust: () => import('@shikijs/langs/rust'),
  sql: () => import('@shikijs/langs/sql'),
  swift: () => import('@shikijs/langs/swift'),
  toml: () => import('@shikijs/langs/toml'),
  tsx: () => import('@shikijs/langs/tsx'),
  typescript: () => import('@shikijs/langs/typescript'),
  xml: () => import('@shikijs/langs/xml'),
  yaml: () => import('@shikijs/langs/yaml'),
}
type Language = keyof typeof languages

const aliases: Record<string, Language> = {
  cjs: 'javascript',
  'c#': 'csharp',
  'c++': 'cpp',
  cs: 'csharp',
  cts: 'typescript',
  h: 'c',
  hpp: 'cpp',
  htm: 'html',
  js: 'javascript',
  jsonc: 'json',
  kt: 'kotlin',
  md: 'markdown',
  mjs: 'javascript',
  mts: 'typescript',
  patch: 'diff',
  ps1: 'powershell',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  sh: 'bash',
  shell: 'bash',
  svg: 'xml',
  ts: 'typescript',
  yml: 'yaml',
  zsh: 'bash',
}

/** Highlighting very long code blocks the window for too long to be worth it. */
const LIMIT = 30_000

export function languageFor(name: string | undefined): Language | null {
  const key = name?.toLowerCase() ?? ''
  if (Object.hasOwn(languages, key)) return key as Language
  return Object.hasOwn(aliases, key) ? aliases[key]! : null
}

export const extensionOf = (path: string): string | undefined => /\.([\w+#]+)$/.exec(path)?.[1]

let highlighter: Promise<HighlighterCore> | null = null

async function highlight(code: string, language: Language): Promise<ThemedToken[][]> {
  highlighter ??= createHighlighterCore({
    themes: [import('@shikijs/themes/github-dark-default')],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })
  const instance = await highlighter
  if (!instance.getLoadedLanguages().includes(language)) await instance.loadLanguage(await languages[language]())
  return instance.codeToTokens(code, { lang: language, theme: 'github-dark-default' }).tokens
}

/** Colored tokens for `code`, or null until they are ready or when the language is unknown. */
export function useHighlight(code: string | null, lang: string | undefined): ThemedToken[][] | null {
  const [result, setResult] = useState<{ code: string; tokens: ThemedToken[][] } | null>(null)
  useEffect(() => {
    const language = languageFor(lang)
    if (code === null || !language || code.length > LIMIT) return
    let stale = false
    highlight(code, language).then(
      (tokens) => !stale && setResult({ code, tokens }),
      () => {}, // Plain text is a fine fallback.
    )
    return () => {
      stale = true
    }
  }, [code, lang])
  return result && result.code === code ? result.tokens : null
}
