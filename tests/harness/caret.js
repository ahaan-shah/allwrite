// Runs in the real app (tests/harness/in-app.py caret): walks the cursor through the whole note.
//  1. Nothing before or after the cursor moves sideways or changes height when it enters a list or quote line.
//  2. A click on any letter puts the cursor at that letter.
//  3. Down and Right get from the top to the bottom without getting stuck, and never change the text.
//     (Not Right in right-to-left lines: with an English word in them the cursor rightly goes back and forth in the text.)
async function main() {
  const v = allwrite.view, wait = (ms) => new Promise((r) => setTimeout(r, ms)), doc = v.state.doc, bad = [], text = doc.toString()
  await wait(1200)
  const line = (n) => doc.line(n)
  const settle = () => new Promise((r) => v.requestMeasure({ read: () => 0, write: () => r() }))
  const show = async (pos) => { v.dispatch({ selection: { anchor: pos }, scrollIntoView: true }); await settle(); await settle() }
  const box = (n) => { const e = v.domAtPos(line(n).from).node; const l = (e.nodeType === 1 ? e : e.parentElement).closest('.cm-line'); return l }
  let moved = 0, checked = 0, clicks = 0, missed = 0
  const say = (kind, n, what) => { if (bad.length < 40) bad.push(`${kind} line ${n}: ${what}`) }
  for (let n = 1; n <= doc.lines; n++) {
    const l = line(n)
    const away = n > 3 ? line(n - 2).from : doc.length > 0 ? line(Math.min(doc.lines, n + 2)).to : 0
    await show(l.to)
    v.dispatch({ selection: { anchor: away } }); await settle()
    const el = box(n)
    if (!el || !el.classList.contains('cm-nest')) continue
    // where the text starts: after the marks
    const start = /^(?:[ \t>]|[-+*](?=\s)|\d+[.)](?=\s)|\[[ xX]\](?=\s))*/.exec(l.text)[0].length
    if (start >= l.text.length || el.classList.contains('cm-codeblock-first') || l.text.startsWith('![', start)) continue
    if (!/\s/.test(l.text[start - 1])) continue // nothing before the text, or a marker alone
    const at = () => { const e = box(n), c = v.coordsAtPos(l.from + start, 1), r = e.getBoundingClientRect(); return [c.left - r.left, r.height] }
    const before = at()
    for (let c = 0; c <= Math.min(l.text.length, start + 1); c++) {
      v.dispatch({ selection: { anchor: l.from + c } }); await settle()
      const now = at(); checked++
      if (Math.abs(now[0] - before[0]) > 0.6 || Math.abs(now[1] - before[1]) > 0.6) { moved++; say('MOVED', n, `cursor at ${c}: ${before.map((x) => x.toFixed(1))} -> ${now.map((x) => x.toFixed(1))} "${l.text.slice(0, 30)}"`); break }
    }
  }
  // clicks
  for (let n = 1; n <= doc.lines; n += 1) {
    const l = line(n)
    if (!l.text.trim()) continue
    const away = n > 3 ? line(n - 2).from : line(Math.min(doc.lines, n + 2)).to
    await show(l.to); v.dispatch({ selection: { anchor: away } }); await settle()
    for (let c = 0; c < l.text.length; c += 7) {
      if (/[\ud800-\udfff\u200d\ufe0f\u0301]/.test(l.text.slice(Math.max(0, c - 1), c + 2)) || box(n)?.closest('.cm-table-widget') || !box(n)) continue // part of a longer sign, or a drawn table
      const p = l.from + c, a = v.coordsAtPos(p, 1), b = v.coordsAtPos(p + 1, -1)
      if (!a || !b || a.top !== b.top || Math.abs(b.left - a.left) < 3) continue // hidden, or not a letter
      const rtl = b.left < a.left
      if (c === 0 && v.textDirectionAt(p) === 1 && box(n).classList.contains('cm-nest')) continue // a click on the bullet goes to the text
      const x = a.left + (b.left - a.left) * 0.2, y = (a.top + a.bottom) / 2, r = v.scrollDOM.getBoundingClientRect()
      if (y < r.top + 4 || y > r.bottom - 4 || v.domAtPos(p).node.parentElement?.closest('.cm-table-widget')) continue
      clicks++
      const got = v.posAtCoords({ x, y })
      if (got !== p) { missed++; say('CLICK', n, `${c} gives ${got - l.from}${rtl ? ' (rtl)' : ''} "${l.text.slice(Math.max(0, c - 5), c + 8)}"`) }
    }
  }
  // keys
  const press = (key) => v.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: { ArrowDown: 40, ArrowRight: 39, ArrowLeft: 37 }[key], bubbles: true, cancelable: true }))
  const walk = async (key, limit) => {
    await show(0); let last = -1, i = 0
    for (; i < limit && v.state.selection.main.head > last; i++) { last = v.state.selection.main.head; if (key === 'ArrowRight' && v.textDirectionAt(last) === 1) v.dispatch({ selection: { anchor: Math.min(doc.length, doc.lineAt(last).to + 1) }, scrollIntoView: true }); else press(key); if (i % 20 === 0) await settle() }
    if (v.state.selection.main.head < doc.length) say('STUCK', doc.lineAt(v.state.selection.main.head).number, `${key} at ${v.state.selection.main.head} of ${doc.length}, dir ${v.textDirectionAt(v.state.selection.main.head)}, after "${text.slice(v.state.selection.main.head - 3, v.state.selection.main.head)}" before "${text.slice(v.state.selection.main.head, v.state.selection.main.head + 3)}", from ${last}`)
    return i
  }
  const downs = await walk('ArrowDown', 3000), rights = await walk('ArrowRight', 20000)
  if (v.state.doc.toString() !== text) bad.push('TEXT CHANGED')
  const o = v.scrollDOM; if (o.scrollWidth > o.clientWidth + 1) bad.push(`HORIZONTAL OVERFLOW ${o.scrollWidth} > ${o.clientWidth}`)
  return [`nest rows checked at ${checked} cursor places, ${moved} moved`, `${clicks} clicks, ${missed} missed`, `${downs} x Down, ${rights} x Right`, ...bad].join(' | ')
}
