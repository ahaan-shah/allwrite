// Runs in the real app (tests/harness/load.py): works hard on a very long note and times every step, including the drawing after it.
async function main() {
  const v = allwrite.view, s = v.scrollDOM, wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {}
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))
  const say = (name) => __TAURI_INTERNALS__.invoke('plugin:window|set_title', { label: 'main', value: 'STEP ' + name })
  const time = async (name, fn) => { await say(name); const t = performance.now(); await fn(); await frame(); out[name] = Math.round(performance.now() - t) }
  const key = (key, mods = {}) => (document.activeElement || v.contentDOM).dispatchEvent(new KeyboardEvent('keydown', { key, code: 'Key' + key.toUpperCase(), keyCode: key.toUpperCase().charCodeAt(0), ctrlKey: true, bubbles: true, cancelable: true, ...mods }))
  const original = v.state.doc, text = original.toString()
  v.focus()
  await wait(1000)

  const scroll = async (each) => {
    let worst = 0, n = 0
    for (; n < 4000; n++) {
      const t = performance.now(), before = s.scrollTop
      s.scrollTop += s.clientHeight * 0.8
      each?.(n)
      await frame()
      worst = Math.max(worst, performance.now() - t)
      if (s.scrollTop <= before + 1) break
    }
    return [n, Math.round(worst)]
  }
  await time('scroll_all', async () => { [out.scroll_steps, out.scroll_worst] = await scroll() })
  await time('jump_top', () => { v.dispatch({ selection: { anchor: 0 }, scrollIntoView: true }) })

  await say('typing')
  // 60 letters each at the start, the middle and the end
  for (const [name, line] of [['start', 9], ['middle', Math.round(original.lines / 2)], ['end', original.lines]]) {
    v.dispatch({ selection: { anchor: v.state.doc.line(line).to }, scrollIntoView: true })
    await wait(600)
    let sum = 0
    for (let i = 0; i < 60; i++) {
      const t = performance.now()
      v.dispatch(v.state.replaceSelection('abc de'[i % 6]), { userEvent: 'input.type' })
      await frame()
      sum += performance.now() - t
    }
    out[`key_${name}`] = Math.round(sum / 60)
  }
  const undoAll = async () => { let n = 0; for (; n < 400 && !v.state.doc.eq(original); n++) { key('z'); if (n % 10 === 0) await frame() } return n }
  await time('undo_typing', undoAll)

  await time('select_all', () => key('a'))
  if (v.state.selection.main.to !== v.state.doc.length) out.select_all = -1
  await time('paste_over_all', () => v.dispatch(v.state.replaceSelection(text), { userEvent: 'input.paste' }))
  await wait(500)
  v.dispatch({ selection: { anchor: v.state.doc.length } })
  await time('paste_at_end', () => v.dispatch(v.state.replaceSelection(text), { userEvent: 'input.paste', scrollIntoView: true }))
  await wait(1500)
  await time('undo_paste', () => { key('z') })

  // many small steps, undone and redone (the editor keeps about 100)
  for (let i = 0; i < 90; i++) v.dispatch({ changes: { from: v.state.doc.line(1 + i * 20).from, insert: `${i} ` }, userEvent: `step${i}` })
  const after = v.state.doc
  await time('undo_redo_90', async () => { out.undo_steps = await undoAll(); for (let i = 0; i < 400 && !v.state.doc.eq(after); i++) { key('z', { shiftKey: true }); if (i % 10 === 0) await frame() } })
  out.redo_ok = v.state.doc.eq(after)
  await undoAll()

  key('h')
  await wait(400)
  const f = [...document.querySelectorAll('.cm-panels input:not([type=checkbox])')]
  f[0].value = 'the'; f[1].value = 'THIS'
  await time('find_typed', () => { for (const x of f) for (const n of ['input', 'keyup', 'change']) x.dispatchEvent(new Event(n, { bubbles: true })) })
  await wait(600)
  const buttons = [...document.querySelectorAll('.cm-panels button')], all = buttons.find((b) => b.textContent === 'replace all') ?? buttons.find((b) => /^all$/i.test(b.textContent))
  await time('replace_all', () => all.click())
  out.replaced = v.state.doc.toString().split('THIS').length - 1
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }))
  v.focus()
  await time('undo_replace', undoAll)

  await time('switch_view_10', async () => { for (let i = 0; i < 10; i++) { key('e'); await frame() } })
  s.scrollTop = 0
  await frame()
  const root = document.documentElement
  await time('resize_scroll', async () => { let n = 0; await scroll((i) => { root.style.width = `${60 + (i % 9) * 5}%`; if (++n > 60) s.scrollTop = s.scrollHeight }) })
  root.style.width = ''
  await wait(500)

  // The file: an edit is saved, taken back, and saved again. The Python side compares the bytes.
  v.dispatch({ changes: { from: 0, insert: 'x' }, userEvent: 'input.type' })
  key('s')
  await wait(1500)
  key('z')
  key('s')
  await wait(1500)
  out.text_same = v.state.doc.eq(original)
  return JSON.stringify(out)
}
