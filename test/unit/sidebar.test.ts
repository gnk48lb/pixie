import { describe, expect, it } from 'vitest'
import { folderName, formatAge } from '../../src/shared/format.ts'
import type { SavedSession, SessionInfo } from '../../src/shared/protocol.ts'
import { firstMessage, foldedRows, sidebarGroups } from '../../src/shared/sidebar.ts'
import { initialView, reduce, type View, type ViewEvent } from '../../src/shared/view.ts'

const view = (dir: string, ...events: ViewEvent[]): View =>
  [{ type: 'project', dir } as const, ...events].reduce(reduce, initialView)
const said = (text: string): ViewEvent => ({ type: 'user', text, images: [] })
const inFile = (sessionFile: string): ViewEvent => ({ type: 'info', info: { sessionFile } as SessionInfo })
const saved = (file: string, dir: string, modified: number, title = file): SavedSession => ({ file, dir, modified, title })
const titles = (groups: ReturnType<typeof sidebarGroups>) => groups.map((group) => [group.name, group.rows.map((row) => row.title)])

describe('sidebarGroups', () => {
  it('lists saved sessions by folder, newest first', () => {
    const list = [saved('a', '/code/notes', 10), saved('b', '/code/budget', 30), saved('c', '/code/notes', 20)]
    expect(titles(sidebarGroups(list, new Map(), null))).toEqual([
      ['budget', ['b']],
      ['notes', ['c', 'a']],
    ])
  })

  it('shows an open session once, with what it is doing, and new ones first', () => {
    const list = [saved('/s/a.jsonl', '/code/notes', 10, 'old question'), saved('/s/b.jsonl', '/code/notes', 20, 'other')]
    const open = new Map([
      ['s1', view('/code/notes', inFile('/s/a.jsonl'), said('old question'), { type: 'run-start' })],
      ['s2', view('/code/notes', said('  a new\n one '))],
    ])
    const [group] = sidebarGroups(list, open, 's2')
    expect(group!.rows.map(({ title, state, session, file }) => [title, state, session, file])).toEqual([
      ['a new one', 'idle', 's2', null],
      ['other', 'idle', null, '/s/b.jsonl'],
      ['old question', 'running', 's1', '/s/a.jsonl'],
    ])
  })

  it('shows a saved session being opened as the one row it was, before pi has reported anything', () => {
    const list = [saved('/s/a.jsonl', '/code/notes', 10, 'old question'), saved('/s/b.jsonl', '/code/budget', 20, 'totals')]
    const opening = [{ type: 'project', dir: '/code/notes', file: '/s/a.jsonl' } as const, { type: 'loading', loading: true } as const]
    const open = new Map([['s1', opening.reduce(reduce, initialView)]])
    const groups = sidebarGroups(list, open, 's1')
    // Its folder stays where it was, too.
    expect(titles(groups)).toEqual([
      ['budget', ['totals']],
      ['notes', ['old question']],
    ])
    expect(groups[1]!.rows[0]).toMatchObject({ session: 's1', file: '/s/a.jsonl', modified: 10, deletable: true })
  })

  it('leaves out an empty new session once it is not on screen', () => {
    const open = new Map([['s1', view('/code/notes')]])
    expect(titles(sidebarGroups([], open, 's1'))).toEqual([['notes', ['New session']]])
    expect(sidebarGroups([], open, null)).toEqual([])
  })

  it('tells apart a waiting and a stopped session', () => {
    const open = new Map([
      ['s1', view('/a', said('one'), { type: 'dialog', dialog: { id: 'd', method: 'confirm', title: 'Sure?', message: '' } })],
      ['s2', view('/a', said('two'), { type: 'exit', code: 1, stderr: '' })],
    ])
    expect(sidebarGroups([], open, null)[0]!.rows.map((row) => row.state)).toEqual(['waiting', 'failed'])
  })

  it('puts Windows paths that differ only in case or a trailing slash together', () => {
    const list = [saved('a', 'C:\\Code\\Notes', 2), saved('b', 'c:\\code\\notes\\', 1)]
    expect(sidebarGroups(list, new Map(), null)).toHaveLength(1)
    expect(sidebarGroups([saved('a', '/code/Notes', 2), saved('b', '/code/notes', 1)], new Map(), null)).toHaveLength(2)
  })

  it('filters by title and folder name', () => {
    const list = [saved('a', '/code/notes', 2, 'Fix the export'), saved('b', '/code/budget', 1, 'Add totals')]
    expect(titles(sidebarGroups(list, new Map(), null, 'EXPORT'))).toEqual([['notes', ['Fix the export']]])
    expect(titles(sidebarGroups(list, new Map(), null, 'budget'))).toEqual([['budget', ['Add totals']]])
    expect(sidebarGroups(list, new Map(), null, 'nothing')).toEqual([])
  })

  it('keeps in a folded folder the session on screen and any that is at work', () => {
    const list = [saved('/s/a.jsonl', '/a', 3, 'saved')]
    const open = new Map([
      ['s1', view('/a', said('on screen'))],
      ['s2', view('/a', said('running'), { type: 'run-start' })],
      ['s3', view('/a', said('quiet'))],
    ])
    const [group] = sidebarGroups(list, open, 's1')
    expect(foldedRows(group!.rows, 's1').map((row) => row.title)).toEqual(['on screen', 'running'])
    expect(foldedRows(group!.rows, null).map((row) => row.title)).toEqual(['running'])
  })

  it('takes the first message as one line', () => {
    expect(firstMessage(view('/a', said('two\n\nlines')))).toBe('two lines')
    expect(firstMessage(view('/a', said('  ')))).toBeNull()
    expect(firstMessage(initialView)).toBeNull()
  })
})

describe('session list labels', () => {
  it('names a folder by its last part', () => {
    expect([folderName('/code/notes/'), folderName('D:\\code\\budget'), folderName('/')]).toEqual(['notes', 'budget', '/'])
  })

  it('gives ages in the largest whole unit', () => {
    const minute = 60_000
    const day = 24 * 60 * minute
    const ages = [0, 59_000, 5 * minute, 3 * 60 * minute, 2 * day, 15 * day, 90 * day, 800 * day]
    expect(ages.map(formatAge)).toEqual(['now', 'now', '5m', '3h', '2d', '2w', '3mo', '2y'])
  })
})
