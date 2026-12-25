---
title: Kitchen sink
tags: [test, everything]
---

# Kitchen sink

Everything allwrite can show, in one note: the everyday things first, then odd mixtures, and mistakes on purpose at the end. All of it is made up. Put the cursor on any line and its Markdown shows; move away and it is drawn again. Nothing should jump sideways while you do that.

## 1. Headings

Look at: six sizes, one below the other, and formatting inside them.

### Heading 3 with **bold**, *italic*, `code` and a [link](https://example.com)

#### Heading 4 with a very long title that has to wrap onto a second row even in a window that is quite wide, or so one hopes

##### Heading 5 with ~~strike~~ and ***bold italic***

###### Heading 6

Underlined heading
------------------

## 2. Text

Look at: each format next to the others, links in an accent color, and code in its own font.

All in one line: **bold**, *italic*, ***both***, ~~gone~~, `code`, [a link](https://example.com/a_b "with a title"), <https://example.com/auto>, https://example.com/bare?q=1&r=2 and **bold with `code` and a [link](https://example.com) in it**, then *italic with **bold** inside*, ~~**bold and gone**~~.

A hard break with two spaces  
and one with a backslash\
and a soft one
in the same paragraph. Escapes: \*not italic\*, \# no heading, \[no link\], 1\. no list. Snake_case_words and 2 * 3 * 4 stay as they are.

Code with ticks: `` a ` b ``, a long one `const reallyLongInlineCode = someFunction(withArguments, thatGoOn, andOn, untilTheLineWraps, more, andMore)` in the text.

Emoji 😀 👩‍👩‍👧‍👦 🇪🇺 👍🏽, accents é ü ñ ő é, CJK 日本語のテキスト 中文文本 한국어 텍스트, Greek αβγ, Cyrillic Привет.

## 3. Lists

Look at: every level has one column for its text. Bullets, numbers and boxes hang to the left of it, and wrapped rows start under the text.

- Bullet with **bold**, `code` and a [link](https://example.com), long enough to wrap onto a second row so the hanging indent can be seen
  - Second level
    1. Number in a bullet
    2. Another
       - [ ] Task in a number
       - [x] Done, with **bold**, `code` and a [link](https://example.com)
         - Fifth level
           - Sixth level, long enough to wrap onto a second row even when the window is wide, as this sentence goes on for a while
- ### A heading in a list
- An item

  with a second paragraph that is long enough to wrap onto a second row of its own, under the text of the item

  ```js
  // code in a list, with a very long line that wraps or scrolls: const x = [1, 2, 3].map((n) => n * 2).filter(Boolean).join(', ')
  const y = 1
  ```

  > and a quote in the list, long enough to wrap onto a second row, with **bold** and `code` and a bit more text at the end
  >
  > - with a list in the quote

* Star bullets
+ Plus bullets

8. Eight
9. Nine
10. Ten
    - in ten
11. Eleven

99. Ninety-nine
100. A hundred

- [ ] Task
- [x] Finished task
  - [ ] Nested task that is long enough to wrap onto a second row, so that the text can be seen to hang under itself

1. One
1. One again
1. And again

- Loose item

- Another loose item

## 4. Quotes

Look at: one bar for each level, all the way down, also next to lists and code.

> A quote with **bold**, *italic*, `code` and a [link](https://example.com), long enough to wrap onto a second row inside of the bar.
>
> > A quote in a quote, also long enough to wrap onto a second row inside of both of the bars at its left side, or so.
> >
> > > And a third level
>
> 1. A list
>    - in a quote
> 2. second
>
> ```python
> def quoted(code):
>     return "in a quote"
> ```
>
> ### A heading in a quote
> | A | table |
> |---|---|
> | in | a quote |

> A lazy quote
that goes on without its mark

## 5. Code

Look at: colors for known languages, and long lines that wrap inside of the box.

```rust
// A long line, which has to stay readable: fn main() { let numbers: Vec<i32> = (1..=100).filter(|n| n % 3 == 0 || n % 5 == 0).collect(); println!("{numbers:?}"); }
fn main() {
    println!("Hello, {}!", "world"); // comment
}
```

```python
def fib(n: int) -> int:
    """Doc string"""
    return n if n < 2 else fib(n - 1) + fib(n - 2)
```

```html
<div class="a"><b>bold</b> &amp; <!-- comment --></div>
```

```json
{ "name": "allwrite", "list": [1, 2.5, true, null] }
```

```sh
for f in *.md; do echo "$f"; done  # a comment
```

```nonsense-language
no colors here
```

~~~
tildes, with ``` inside
~~~

    indented code
        deeper

## 6. Tables

Look at: aligned columns, formatting in cells, and a wide table that scrolls by itself. Click a table to edit its text.

| Left | Center | Right | Mixed |
|:-----|:------:|------:|-------|
| a | b | 1 | **bold** and *italic* |
| longer text here | x | 22 | `code` and ~~gone~~ |
| | | | an empty row but for this |
| [link](https://example.com) | a \| pipe | 333 | `a \| b` |

| One | Two | Three | Four | Five | Six | Seven | Eight | Nine | Ten | Eleven | Twelve |
|---|---|---|---|---|---|---|---|---|---|---|---|
| wide | wide | wide | wide | wide | wide | wide | wide | wide | wide | wide | wide |
| 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |

| Wide cell | Picture |
|---|---|
| A cell with a lot of text in it, so much that it has to wrap onto several rows because the column is not nearly wide enough for it all | ![tiny](img/tiny.png) |
| https://example.com/a/long/address/in/a/table/cell/that/does/not/break | ![](img/drawing.svg) |

## 7. Pictures

Look at: none is wider than the text, small ones keep their size, and the ones in a list or quote line up with it.

In the text: ![tiny](img/tiny.png) sits in the line, ![](img/tiny.png)![](img/tiny.png) two in a row.

![PNG](img/plain.png)

![JPEG](img/photo.jpg)

![SVG](img/drawing.svg) ![WebP](img/small.webp) ![GIF](img/moving.gif)

![Transparent](img/transparent.png)

![Huge, 6000 by 4000](img/huge.png)

![Very wide](img/wide.png)

![Very tall](img/tall.png)

- A picture in a list ![](img/tiny.png) and one below

  ![](img/drawing.svg)
- next item

> ![In a quote](img/drawing.svg)

[![A picture that is a link](img/drawing.svg)](https://example.com)

![With spaces](<img/name with spaces (1).png>) and ![encoded](img/name%20with%20spaces%20%281%29.png)

## 8. Lines across

Look at: three ways to write the same line.

---

***

___

## 9. Right to left

Look at: Arabic and Hebrew start at the right, and so do their bullets, numbers and quote bars.

عربي: هذا نص من اليمين إلى اليسار مع كلمة English في الوسط.

עברית: זהו טקסט מימין לשמאל, 123.

- פריט ברשימה עם מספיק טקסט כדי לעבור לשורה שנייה, כך שאפשר לראות שהשורה השנייה מתחילה מתחת לטקסט ולא מתחת לנקודה
  1. פריט מקונן
  2. [ ] משימה

> ציטוט בעברית

## 10. Shown as typed

Look at: allwrite does not draw these. They stay as plain, readable text.

A footnote[^1] and another[^note]. Math: $e^{i\pi} + 1 = 0$ and

$$
\int_0^1 x^2 \, dx = \tfrac{1}{3}
$$

Inline <b>HTML</b>, <kbd>Ctrl</kbd>+<kbd>K</kbd>, and a block:

<details>
<summary>Summary</summary>

Hidden **text**.

</details>

<!-- a comment -->

A [reference link][ref], a [short one][], an ![image by reference][pic].

Term
: Definition

==highlight==, H~2~O, x^2^, :smile:

[^1]: The first footnote.
[^note]: The second, with **bold**.

[ref]: https://example.com "Title"
[short one]: https://example.com/short
[pic]: img/tiny.png

## 11. Awkward on purpose

Look at: words and addresses with no place to break must not make the page scroll sideways.

An unbroken word: Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaftsmitgliedsversammlungsprotokollführerin and an address https://example.com/a/very/long/path/that/never/ends/and/has/no/spaces/at/all/so/it/has/to/break/somewhere/in/the/middle/of/it/index.html?with=a&long=query&string=too#and-a-fragment

Setext heading
with two lines
==============

# Closed heading #

[]() [empty]() ****  __ ``

A table with too few and too many cells:

| Uneven | rows |
|---|---|
| one |
| one | two | three |

An empty code block:

```
```

## 12. Mistakes on purpose

Look at: broken Markdown stays as text, and a picture that cannot be shown says why. None of this is a fault of the app.

A picture that does not exist: ![Missing](img/not-there.png)

A file that is not a picture: ![Broken](img/broken.png)

A picture without an address: ![]()

**unclosed bold and *mixed** up* marks, `unclosed code, [unclosed link](https://example.com, ![unclosed](img/

- 
-
- [ ]
1.

| not | a table

|---|---|

#No space after the mark

> 

###

```js
// never closed
const last = `line`
