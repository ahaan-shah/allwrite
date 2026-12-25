// Line endings and minimal edits.

export type Eol = '\n' | '\r\n' | '\r'

/** The line ending most lines of a file use, and whether others are mixed in. */
export function lineEnding(text: string): { eol: Eol; mixed: boolean } {
  const count = (re: RegExp) => text.match(re)?.length ?? 0
  const cr = text.includes('\r')
  const crlf = cr ? count(/\r\n/g) : 0
  const kinds: Array<[Eol, number]> = [['\n', cr ? count(/\n/g) - crlf : 1], ['\r\n', crlf], ['\r', cr ? count(/\r/g) - crlf : 0]]
  kinds.sort((a, b) => b[1] - a[1])
  return { eol: kinds[0][0], mixed: kinds[1][1] > 0 }
}

/** The one stretch that has to change to turn `a` into `b`, so the cursor and the scroll position stay. */
export function difference(a: string, b: string): { from: number; to: number; insert: string } | null {
  if (a === b) return null
  const max = Math.min(a.length, b.length)
  // Comparing slices is native code; comparing characters here is not.
  const longest = (limit: number, same: (n: number) => boolean) => {
    let lo = 0, hi = limit
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (same(mid)) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  const half = (s: string, i: number) => /[\ud800-\udbff]/.test(s[i - 1] ?? '')
  let start = longest(max, (n) => a.slice(0, n) === b.slice(0, n))
  if (half(a, start)) start--
  let end = longest(max - start, (n) => a.slice(a.length - n) === b.slice(b.length - n))
  if (end && half(a, a.length - end)) end--
  return { from: start, to: a.length - end, insert: b.slice(start, b.length - end) }
}
