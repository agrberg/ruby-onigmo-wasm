# CLAUDE.md

Guidance for Claude Code in this repository.

## What this is

Ruby's Onigmo regex engine and the `Regexp.new` escape step, built to WebAssembly from the CRuby tag in `.tool-versions`. See [README.md](README.md) for use and [ARCHITECTURE.md](ARCHITECTURE.md) for the build.

## Commands

```bash
npm ci
rake                    # fetch, build, then test (the default task)
rake build              # dist/onigmo.mjs and dist/onigmo.wasm only
rake "update[4.1.0]"    # pin another Ruby, then run rake
rake upstream           # exit 1 if ruby/ruby has a newer stable tag
```

`rake test` aborts unless the running Ruby equals the pin. The tests compare the build with the live Ruby.

## Rules that need more than one file to see

- **Every patch and marker raises when its target is missing.** `Patches.patch` in `patches.rb` and `escape_step` in the `Rakefile` must never skip silently. A Ruby bump that moves the text must fail the build with the file name.
- **`src/escape_shim.h` copies Ruby helpers.** Each helper names its Ruby source file. When Ruby changes the original, update the copy.
- **The corpus is the contract.** Add patterns to `test/corpus/*.txt` (valid) or `invalid.txt` (Ruby rejects). `test/compare.rb` checks both against live Ruby.
- **Offsets are UTF-16 indices.** The C side returns byte offsets. Only `js/index.mjs` converts them.
- **Language split:** Ruby for scripts and tests, C for the engine glue, JavaScript only where WebAssembly runs. `test/api.mjs` is JavaScript because it checks heap use and `free()`, which Ruby has no counterpart for.

## Gotchas

- The file-edit tool can turn a backslash followed by `u` and 4 hex digits into the literal character. In `test/probe.rb`, `BMP_A` is a `"\\"` string joined to `'u0041'`. After an edit that contains such an escape, check the bytes with `od -c`.
- In Ruby, a `String#sub` replacement string reads `\0` as "the whole match". Use the block form when the replacement has backslashes.
- Ruby 4.0.10 returns BINARY-encoded keys from `Regexp#named_captures` for non-ASCII names. `test/ruby_side.rb` converts them to UTF-8.
