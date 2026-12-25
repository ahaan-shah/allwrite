// Runs in the real app (tests/harness/in-app.py ui): the parts of the interface that only show when used.
async function main() {
  const out = [], wait = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)]
  const ok = (what, yes, more = '') => out.push(`${yes ? 'ok  ' : 'FAIL'} ${what}${yes || !more ? '' : ': ' + more}`)
  const code = (key) => ({ ',': 'Comma', Escape: 'Escape', F10: 'F10' })[key] ?? 'Key' + key.toUpperCase()
  const press = async (key, mods = {}) => {
    const at = document.activeElement || document.body
    at.dispatchEvent(new KeyboardEvent('keydown', { key, code: code(key), keyCode: { Escape: 27 }[key] ?? 0, bubbles: true, cancelable: true, ...mods }))
    await wait(150)
  }
  const ctrl = (key) => press(key, { ctrlKey: true })
  const kind = () => ($('#overlay').hidden ? '' : $('#overlay').dataset.place)
  const focus = () => document.body.classList.contains('focus-mode')
  const bg = () => getComputedStyle(document.body).backgroundColor
  const dark = () => bg().match(/\d+/g).slice(0, 3).reduce((a, b) => a + +b, 0) < 380
  await wait(1200)

  // Colors: all three, live, and the control follows
  const first = bg()
  await ctrl(',')
  ok('settings open', kind() === 'settings', kind())
  const cell = (t) => $$('.segmented button').find((b) => b.textContent === t)
  for (const [name, isDark] of [['Light', false], ['Dark', true]]) {
    cell(name).click()
    await wait(500)
    ok(`Colors: ${name} applies at once`, dark() === isDark, bg())
    ok(`Colors: ${name} is the marked choice`, cell(name).classList.contains('on') && $$('.segmented .on').length === 1)
  }
  cell('System').click()
  await wait(500)
  ok('Colors: System is the first palette again', bg() === first, `${bg()} not ${first}`)
  await press('Escape')
  ok('Escape closes settings', kind() === '')

  // Every row of every list lights up under the pointer, and only that one.
  const unlit = (rows) => rows.filter((r) => {
    const b = r.getBoundingClientRect()
    r.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: 3, movementY: 3, clientX: b.left + 9, clientY: b.top + 9 }))
    return !r.classList.contains('on') || rows.filter((x) => x.classList.contains('on')).length !== 1
  }).length
  for (const [name, open] of [['main menu', () => press('F10')], ['palette', () => ctrl('p')]]) {
    await open()
    const rows = $$('#overlay .row'), bad = unlit(rows)
    ok(`${name}: every one of ${rows.length} rows lights up`, rows.length > 3 && bad === 0, `${bad} do not`)
    await press('Escape')
  }

  // Focus mode: Escape first closes what is open, then leaves
  await press('F', { ctrlKey: true, shiftKey: true })
  ok('focus mode on, top bar gone', focus() && !$('#topbar').offsetHeight)
  await press('F10')
  ok('F10 opens the menu in focus mode', kind() === 'menu')
  const r = $('.menu').getBoundingClientRect()
  ok('the menu is inside of the window', r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight)
  await press('Escape')
  ok('Escape closes the menu, focus mode stays', kind() === '' && focus())
  await ctrl('p')
  await press('Escape')
  ok('the same with the palette', kind() === '' && focus())
  await ctrl('f')
  const find = !!$('.cm-panels input')
  await press('Escape')
  ok('the same with the find bar', find && !$('.cm-panels input') && focus())
  await press('Escape')
  ok('one more Escape leaves', !focus() && $('#topbar').offsetHeight > 0)
  ok('the cursor is back in the text', document.activeElement === allwrite.view.contentDOM)

  const eye = $('#topbar [data-cmd="source"]')
  const note = allwrite.doc.mode === 'markdown'
  await press('F10')
  const inMenu = $$('.menu .row').some((x) => x.dataset.id === 'source')
  await press('Escape')
  ok(note ? 'a note has the source button and menu row' : 'a code file has neither source button nor menu row', !!eye?.offsetWidth === note && inMenu === note)
  return out.join(' | ')
}
