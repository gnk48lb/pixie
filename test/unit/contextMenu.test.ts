import type { ContextMenuParams } from 'electron'
import { describe, expect, it } from 'vitest'
import { contextItems } from '../../src/main/contextMenu.ts'

const editFlags = { canCut: false, canCopy: false, canPaste: true, canSelectAll: true } as ContextMenuParams['editFlags']
const menu = (isEditable: boolean, selectionText: string) =>
  contextItems({ isEditable, selectionText, editFlags }).map((item) => item.role ?? item.type)

describe('the right-click menu', () => {
  it('copies selected text, and does not open without any', () => {
    expect(menu(false, 'some words')).toEqual(['copy'])
    expect(menu(false, ' \n')).toEqual([])
  })

  it('edits in a text box, offering only what can be done', () => {
    expect(menu(true, '')).toEqual(['cut', 'copy', 'paste', 'separator', 'selectAll'])
    expect(contextItems({ isEditable: true, selectionText: '', editFlags }).map((item) => item.enabled)).toEqual([
      false,
      false,
      true,
      undefined,
      true,
    ])
  })
})
