import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { SheetQrWarning } from './SheetQrWarning'

afterEach(cleanup)

it('updates the quiet indicator when a live metadata edit finishes, including recovery to a complete QR', () => {
  const view = (warning?: string) => <><input aria-label="欄" /><SheetQrWarning host={document.body}
    header={{ x: .9, y: .02, w: .06, h: .05 }} warning={warning} /></>
  const { rerender } = render(view()), field = screen.getByRole('textbox')
  act(() => field.focus())
  rerender(view('セリフ本文（1件）'))
  expect(screen.queryByRole('button')).toBeNull()
  act(() => field.blur())
  const button = screen.getByRole('button', { name: 'QRの復元情報を確認' })
  expect(screen.queryByRole('tooltip')).toBeNull()
  act(() => button.focus())
  expect(screen.getByRole('tooltip').textContent).toBe('セリフ本文（1件）')
  fireEvent.keyDown(button, { key: 'Escape' })
  expect(screen.queryByRole('tooltip')).toBeNull()
  act(() => field.focus())
  rerender(view())
  expect(screen.queryByRole('button')).toBe(button)
  act(() => field.blur())
  expect(screen.queryByRole('button')).toBeNull()
})
