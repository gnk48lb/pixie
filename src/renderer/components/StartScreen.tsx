import { folderName } from '../../shared/format.ts'
import type { StartupInfo } from '../../shared/protocol.ts'
import { Mark } from './icons.tsx'

interface Props {
  startup: StartupInfo | null
  opening: boolean
  onOpen: (dir?: string) => void
}

export function StartScreen({ startup, opening, onOpen }: Props) {
  return (
    <main className="flex min-h-0 flex-1 flex-col items-center gap-6 overflow-y-auto px-6 pt-[16vh] pb-10">
      <Mark size={52} />
      <button
        onClick={() => onOpen()}
        disabled={opening}
        className="rounded-[10px] bg-fg px-5 py-2.5 font-semibold text-bg disabled:opacity-60"
      >
        {opening ? 'Starting pi…' : 'Open a project folder'}
      </button>
      {startup && startup.recents.length > 0 && (
        <section className="w-full max-w-[560px]">
          <h2 className="mb-1.5 px-3 text-[13px] text-faint">Recent</h2>
          <ul>
            {startup.recents.map((dir) => (
              <li key={dir}>
                <button
                  onClick={() => onOpen(dir)}
                  disabled={opening}
                  title={dir}
                  className="flex w-full items-baseline gap-3 rounded-lg px-3 py-1.5 text-left hover:bg-hover"
                >
                  <span className="shrink-0">{folderName(dir)}</span>
                  <span className="min-w-0 truncate text-[13px] text-faint">{dir}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {startup && <p className="mt-auto text-[13px] text-faint">pi {startup.piVersion}</p>}
    </main>
  )
}
