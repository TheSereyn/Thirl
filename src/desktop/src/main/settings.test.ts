import { ResponseError, type MessageConnection } from 'vscode-jsonrpc/node'
import { expect, test } from 'vitest'
import { SettingsCalls } from './settings'

function settingsThatAnswer(answer: () => unknown): { settings: SettingsCalls; sent: unknown[][] } {
  const sent: unknown[][] = []
  const sendRequest = async (...request: unknown[]): Promise<unknown> => {
    sent.push(request)
    return answer()
  }
  const connection = { sendRequest } as unknown as MessageConnection
  return { settings: new SettingsCalls(() => connection), sent }
}

test('passes on what the engine remembers, and nothing that it does not know', async () => {
  const { settings } = settingsThatAnswer(() => ({
    settings: { screenReaderMode: true, extra: 1 },
    isUnreadable: false
  }))

  expect(await settings.read()).toEqual({
    ok: true,
    value: { settings: { screenReaderMode: true }, isUnreadable: false }
  })
})

test.each([null, {}, { settings: { screenReaderMode: 'yes' }, isUnreadable: false }])(
  'takes no answer like %j',
  async (answer) => {
    const { settings } = settingsThatAnswer(() => answer)

    expect(await settings.read()).toEqual({ ok: false, code: -1 })
  }
)

test('sends only the settings that change', async () => {
  const { settings, sent } = settingsThatAnswer(() => null)

  expect(await settings.change({ screenReaderMode: true, extra: 1 })).toEqual({ ok: true })
  expect(sent).toEqual([['settings/change', { screenReaderMode: true }]])
})

test('gives the page the code when the file cannot be written', async () => {
  const { settings } = settingsThatAnswer(() => {
    throw new ResponseError(1008, 'The settings cannot be saved.')
  })

  expect(await settings.change({ screenReaderMode: true })).toEqual({ ok: false, code: 1008 })
})

test.each([undefined, 'on', { screenReaderMode: 1 }, { screenReaderMode: null }])(
  'refuses the change %j, and sends nothing',
  (changes) => {
    const { settings, sent } = settingsThatAnswer(() => null)

    expect(() => settings.change(changes)).toThrow('Invalid value from the page')
    expect(sent).toEqual([])
  }
)
