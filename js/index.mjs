import createModule from '../dist/onigmo.mjs';

const OPTION_BITS = { i: 1, x: 2, m: 4 };
const ALL_OPTION_BITS = 7;
const BINARY_FLAG = 32; // Ruby's ARG_ENCODING_NONE, the n flag
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class RegexpError extends SyntaxError {
  constructor(message) {
    super(message);
    this.name = 'RegexpError';
  }
}

// Ruby hands Onigmo only the i, x, and m bits. Its other bits, such as 16 for fixed encoding, change nothing here.
function optionBits(flags) {
  if (typeof flags === 'number') {
    if (flags & BINARY_FLAG) throw new TypeError('The n flag (binary mode) is not supported');
    return flags & ALL_OPTION_BITS;
  }
  let bits = 0;
  for (const flag of flags ?? '') {
    if (!(flag in OPTION_BITS)) throw new TypeError(`Unknown regexp flag: ${flag}`);
    bits |= OPTION_BITS[flag];
  }
  return bits;
}

function utf8Length(codePoint) {
  if (codePoint < 0x80) return 1;
  if (codePoint < 0x800) return 2;
  return codePoint < 0x10000 ? 3 : 4;
}

// Maps UTF-16 indices to UTF-8 byte offsets and back. A lone surrogate is one UTF-16 unit and, like
// TextEncoder, three bytes (U+FFFD).
function indexMaps(text, byteLength) {
  const toByte = new Int32Array(text.length + 1);
  const toUnit = new Int32Array(byteLength + 1);
  let unit = 0;
  let byte = 0;
  for (const char of text) {
    const codePoint = char.codePointAt(0);
    toByte[unit] = byte;
    toUnit[byte] = unit;
    unit += char.length;
    byte += utf8Length(codePoint);
    if (char.length === 2) toByte[unit - 1] = byte;
  }
  toByte[unit] = byte;
  toUnit[byte] = unit;
  return { toByte, toUnit };
}

function charLength(leadByte) {
  if (leadByte < 0xc0) return 1;
  if (leadByte < 0xe0) return 2;
  return leadByte < 0xf0 ? 3 : 4;
}

const isPrintableAscii = (code) => code >= 0x20 && code < 0x7f;
const isAsciiSpace = (code) => code === 0x20 || (code >= 0x09 && code <= 0x0d);
const hex = (code, width) => code.toString(16).toUpperCase().padStart(width, '0');

// Ruby's rb_reg_expr_str: the source is copied as is unless it has a "/" or an ASCII character that does not print.
// Then every non-ASCII character becomes \uXXXX, "/" becomes \/, and a non-printing ASCII character that is not
// white space becomes \xHH. A backslash keeps the character after it.
function escapeSource(source) {
  const chars = [...source].map((char) => (/\p{Surrogate}/u.test(char) ? '�' : char));
  const needsEscape = chars.some((char) => char === '/' || (char.codePointAt(0) < 0x80 && !isPrintableAscii(char.codePointAt(0))));
  if (!needsEscape) return chars.join('');
  let escaped = '';
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i];
    const code = char.codePointAt(0);
    if (char === '\\' && i + 1 < chars.length) escaped += char + chars[++i];
    else if (code >= 0x80) escaped += code < 0x10000 ? `\\u${hex(code, 4)}` : `\\u{${hex(code, 1)}}`;
    else if (char === '/') escaped += '\\/';
    else if (isPrintableAscii(code) || isAsciiSpace(code)) escaped += char;
    else escaped += `\\x${hex(code, 2)}`;
  }
  return escaped;
}

// Ruby's rb_reg_desc: the escaped source between slashes, then the option letters m, i, x.
function describe(source, options) {
  return `/${escapeSource(source)}/${options & 4 ? 'm' : ''}${options & 1 ? 'i' : ''}${options & 2 ? 'x' : ''}`;
}

// Ruby's start rule: a fraction truncates, a negative value counts characters back from the end, and one past the
// end clamps. Returns a UTF-16 index, or null when a negative start lies before the text, where Ruby finds no match.
function startIndex(text, start) {
  if (!Number.isFinite(start)) throw new RangeError(`start must be a finite number, not ${start}`);
  const whole = Math.trunc(start);
  if (whole >= 0) return Math.min(whole, text.length);
  const chars = [...text];
  if (-whole > chars.length) return null;
  return chars.slice(0, chars.length + whole).join('').length;
}

export async function load(moduleOptions) {
  const wasm = await createModule(moduleOptions);
  wasm._rx_init();
  const rubyVersion = wasm.UTF8ToString(wasm._rx_ruby_version());
  const unicodeVersion = wasm.UTF8ToString(wasm._rx_unicode_version());
  const registry = new FinalizationRegistry((handle) => wasm._rx_free(handle));
  // A matchAll iterator that is dropped before it ends never runs its finally, so the collector frees its text copy.
  const bufferRegistry = new FinalizationRegistry((pointer) => wasm._free(pointer));

  const outOfMemory = () => new RangeError('Out of WebAssembly memory');

  // The caller must free the pointer.
  function copyToHeap(bytes) {
    const pointer = wasm._malloc(bytes.length + 1);
    if (pointer === 0) throw outOfMemory();
    wasm.HEAPU8.set(bytes, pointer);
    return pointer;
  }

  class Regex {
    #handle;
    #pattern;

    constructor(handle, source, options) {
      this.#handle = handle;
      this.#pattern = { source, options };
      registry.register(this, handle, this);
    }

    get source() {
      return this.#pattern.source;
    }

    get options() {
      return this.#pattern.options;
    }

    get names() {
      this.#assertLive();
      const length = wasm._rx_names(this.#handle);
      if (length < 0) throw outOfMemory();
      const first = wasm._rx_names_data() / 4;
      const records = wasm.HEAP32.subarray(first, first + length);
      const names = {};
      for (let i = 0; i < length; i += 3 + records[i + 2]) {
        const name = decoder.decode(wasm.HEAPU8.subarray(records[i] >>> 0, records[i + 1] >>> 0));
        // defineProperty, because assigning to a group named __proto__ would set the prototype.
        Object.defineProperty(names, name, {
          value: Array.from(records.subarray(i + 3, i + 3 + records[i + 2])),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return names;
    }

    match(text, start = 0) {
      const matches = this.matchAll(text, start);
      try {
        return matches.next().value ?? null;
      } finally {
        matches.return();
      }
    }

    // Checks the arguments now, so that a bad call throws here and not at the first step of the loop.
    matchAll(text, start = 0) {
      this.#assertLive();
      const from = startIndex(text, start);
      if (from === null) return this.#search(null);
      const bytes = encoder.encode(text);
      const subject = { bytes, ...indexMaps(text, bytes.length), pointer: copyToHeap(bytes) };
      subject.position = subject.toByte[from];
      const matches = this.#search(subject);
      bufferRegistry.register(matches, subject.pointer, subject);
      return matches;
    }

    free() {
      if (this.#handle === 0) return;
      registry.unregister(this);
      wasm._rx_free(this.#handle);
      this.#handle = 0;
    }

    #assertLive() {
      if (this.#handle === 0) throw new Error('Regex was freed');
    }

    // Ruby's String#scan rule: after an empty match, the next search starts one character later.
    *#search(subject) {
      if (subject === null) return;
      const { bytes, toUnit, pointer } = subject;
      let { position } = subject;
      try {
        while (position <= bytes.length) {
          this.#assertLive();
          const count = wasm._rx_search(this.#handle, pointer, bytes.length, position);
          if (count === -1) return;
          if (count === -3) throw outOfMemory();
          if (count < 0) throw new RegexpError(wasm.UTF8ToString(wasm._rx_message()));
          const view = wasm.HEAP32.subarray(wasm._rx_result() / 4, wasm._rx_result() / 4 + 2 * count);
          const offsets = Array.from({ length: count }, (_, i) =>
            view[2 * i] < 0 ? null : [toUnit[view[2 * i]], toUnit[view[2 * i + 1]]],
          );
          const [begin, end] = [view[0], view[1]];
          yield { offsets };
          position = begin === end ? end + (end < bytes.length ? charLength(bytes[end]) : 1) : end;
        }
      } finally {
        bufferRegistry.unregister(subject);
        wasm._free(pointer);
      }
    }
  }

  function compile(source, flags) {
    const options = optionBits(flags);
    const bytes = encoder.encode(source);
    const pointer = copyToHeap(bytes);
    let handle;
    try {
      handle = wasm._rx_compile(pointer, bytes.length, options);
    } finally {
      wasm._free(pointer);
    }
    if (handle === 0) {
      if (wasm._rx_out_of_memory()) throw outOfMemory();
      throw new RegexpError(`${wasm.UTF8ToString(wasm._rx_message())}: ${describe(source, options)}`);
    }
    return new Regex(handle, source, options);
  }

  return { rubyVersion, unicodeVersion, compile };
}
