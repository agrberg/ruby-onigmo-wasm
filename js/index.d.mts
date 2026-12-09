/** Thrown for an invalid pattern, with the message text that Ruby's `RegexpError` has. */
export class RegexpError extends SyntaxError {
  name: 'RegexpError';
}

/**
 * Flag letters (`'i'`, `'m'`, `'x'`) or Ruby's `Regexp` option bits (`IGNORECASE` 1, `EXTENDED` 2, `MULTILINE` 4).
 * As in Ruby, a number keeps only those three bits, so `16` (fixed encoding) changes nothing. The `n` bit, `32`, throws `TypeError`.
 */
export type Flags = string | number;

/** `[begin, end]` as UTF-16 indices into the subject, so `text.slice(begin, end)` is the matched text. */
export type Span = [begin: number, end: number];

export interface Match {
  /** Index 0 is the whole match. A group that did not take part is `null`. */
  offsets: (Span | null)[];
}

export interface Regex {
  /** The pattern text that you passed. */
  readonly source: string;
  /** The option bits that apply: `i` 1, `x` 2, `m` 4. For example, `'ix'` reads back as `3`. */
  readonly options: number;
  /** Group numbers for each name. Ruby allows one name on several groups. Throws after `free()`. */
  readonly names: Record<string, number[]>;
  /**
   * First match at or after the UTF-16 index `start`, or `null`. As in Ruby, a fraction truncates, a negative `start`
   * counts characters back from the end of `text`, and a `start` past the end counts as the end. A `start` that is not
   * finite throws `RangeError`. Throws after `free()`.
   */
  match(text: string, start?: number): Match | null;
  /** All matches, with the advance rule of Ruby's `String#scan`. `start` works as in `match`. It throws after `free()`, and so does each later step. */
  matchAll(text: string, start?: number): Generator<Match, void, undefined>;
  /** Releases the compiled pattern. Calling it twice is safe. Dropped regexes are also freed by the garbage collector. `source` and `options` still work afterwards. */
  free(): void;
}

export interface Onigmo {
  /** The Ruby version whose Onigmo is built in, for example `'4.0.10'`. */
  rubyVersion: string;
  /** The Unicode version of the character tables, for example `'17.0.0'`. */
  unicodeVersion: string;
  /**
   * Like `Regexp.new(source, flags)`. Throws `RegexpError` for an invalid pattern, `TypeError` for an unknown flag
   * letter or the `n` bit, and `RangeError` when WebAssembly memory runs out.
   */
  compile(source: string, flags?: Flags): Regex;
}

/** `moduleOptions` pass to the Emscripten module factory, for example `{ locateFile }`. */
export function load(moduleOptions?: Record<string, unknown>): Promise<Onigmo>;
