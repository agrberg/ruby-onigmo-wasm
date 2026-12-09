# ruby-onigmo-wasm

Ruby's own regular expression engine, compiled to WebAssembly. Use it in a browser or in Node to match patterns the way Ruby 4.0.10 does.

The build contains Onigmo, the engine inside CRuby, taken from the Ruby 4.0.10 source. It also contains the escape step that `Regexp.new` runs before Onigmo, for example to turn `\u{1F600}` into bytes. The package is 156 KB gzip.

## Why not another build?

| Option | Difference |
|---|---|
| [`vscode-onigmo`](https://github.com/RedCMD/vscode-Onigmo) | Upstream Onigmo 5.13.5. It does not match Ruby 4: for example, it has no absence operator `(?~…)`. |
| Upstream Onigmo 6.2.0 | The last release is from 2019. It misses Ruby's later engine changes and uses Unicode 12.1. |
| [`@ruby/4.0-wasm-wasi`](https://www.npmjs.com/package/@ruby/4.0-wasm-wasi) | All of CRuby, about 4.9 MB gzip. It is correct, but large. |

This package matches Ruby's behavior and stays small. The tests compare it with a real Ruby on 2520 pattern and subject pairs, 20 invalid patterns, and 89 hand-picked probes. They compare match offsets, all matches, group names, and error messages.

## Install

```sh
npm install ruby-onigmo-wasm
```

## Use

```js
import { load } from 'ruby-onigmo-wasm';

const oni = await load();
console.log(oni.rubyVersion, oni.unicodeVersion); // '4.0.10' '17.0.0'

const regex = oni.compile('(?<year>\\d{4})-(?<month>\\d\\d)');
const found = regex.match('on 2024-01');
// { offsets: [[3, 10], [3, 7], [8, 10]] }
const [begin, end] = found.offsets[0];
'on 2024-01'.slice(begin, end); // '2024-01'

regex.names; // { year: [1], month: [2] }
for (const m of regex.matchAll('a1b22')) console.log(m.offsets[0]);
regex.free();
```

Vite, webpack, and other bundlers find `onigmo.wasm` next to `onigmo.mjs` and copy it. In another setup, pass `locateFile` to `load` to say where the file is.

## API

`load(moduleOptions?)` returns a promise for an object with these members. `moduleOptions` pass to the Emscripten module, for example `{ locateFile }`.

| Member | Meaning |
|---|---|
| `rubyVersion`, `unicodeVersion` | The Ruby and Unicode versions that this build matches. |
| `compile(source, flags?)` | Like `Regexp.new(source, flags)`. `flags` is a string of `i`, `m`, `x`, or Ruby's option number. A number keeps only the `i`, `x`, and `m` bits, as in Ruby, and the `n` bit (32) throws `TypeError`. It throws `RegexpError` for an invalid pattern, `TypeError` for an unknown flag letter, and `RangeError` when WebAssembly memory runs out. |

`compile` returns a `Regex`:

| Member | Meaning |
|---|---|
| `source` | The pattern text that you passed. |
| `options` | The option bits that apply: `i` 1, `x` 2, `m` 4. For example, `'ix'` reads back as `3`. |
| `names` | An object that maps each group name to its group numbers. Ruby allows one name on several groups. |
| `match(text, start = 0)` | The first match at or after the UTF-16 index `start`, or `null`. As in Ruby, a fraction truncates, a negative `start` counts characters back from the end of `text`, and a `start` past the end counts as the end. A `start` that is not finite throws `RangeError`. |
| `matchAll(text, start = 0)` | A generator of all matches. After an empty match, the next search starts one character later, as in `String#scan`. `start` works as in `match`. |
| `free()` | Releases the compiled pattern. The garbage collector also releases a dropped `Regex`. After `free()`, `names`, `match`, and `matchAll` throw `Error`, and so does each later step of a loop that is already running. `source` and `options` still work. |

As in Ruby, plain parentheses do not capture when a pattern also has named groups. A match is `{ offsets }`. `offsets[0]` is the whole match and `offsets[n]` is group `n`. Each entry is `[begin, end]` as UTF-16 indices, or `null` for a group that did not take part. Use `text.slice(begin, end)` to read the text.

`RegexpError` has the message that Ruby gives, for example `end pattern with unmatched parenthesis: /(/`. Types are in `js/index.d.mts`.

## Limits

- The build handles UTF-8 text only. JavaScript strings always fit. There is no `n` flag and no binary (ASCII-8BIT) mode.
- There is no `Regexp.timeout`. A pattern with catastrophic backtracking blocks the thread. To bound the time, run matches in a Web Worker and end the worker after a time limit.
- A pattern can nest groups 499 levels deep. Ruby allows 4095. Deeper nesting throws `RegexpError` with Ruby's message `parse depth limit over`. A JavaScript engine stops a recursion that deep with an exception that corrupts the module, so the build refuses it first.
- A lone surrogate in a JavaScript string counts as the character U+FFFD, as `TextEncoder` encodes it.
- The source in an error message follows Ruby's rules for `/`, control characters, and non-ASCII characters when Ruby's default external encoding is UTF-8. With another default encoding, Ruby writes non-ASCII characters in a different way.
- The package matches one Ruby version. The table shows which.

| Package | Ruby | Unicode |
|---|---|---|
| 0.1.0 | 4.0.10 | 17.0.0 |

## Build from source

You need Ruby 4.0.10, Node 24, and Emscripten 7.0.2. [ARCHITECTURE.md](ARCHITECTURE.md) explains the build and how to move to a newer Ruby.

```sh
npm ci
rake
```

`rake` fetches the Ruby sources, builds `dist/`, and compares the build with your Ruby. It stops with an error if your Ruby is not the pinned version.

## License

The code in this repository is MIT. See [LICENSE](LICENSE). The build includes code from Onigmo, CRuby, and Emscripten under their own licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
