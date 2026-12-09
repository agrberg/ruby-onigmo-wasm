# Architecture

This document explains how `dist/onigmo.wasm` is built from CRuby, and how to move the build to a newer Ruby.

## Pieces

| Path | Role |
|---|---|
| `.tool-versions` | Pins Ruby (the source tag and the Ruby that runs the tests) and Node. |
| `Rakefile` | The tasks `fetch`, `build`, `test`, `update`, `upstream`, and `release_notes`. |
| `patches.rb` | Text patches applied to the copied Ruby sources. |
| `src/` | Files that the build adds: `config.h`, `escape_shim.h`, `wrapper.c`, and a stub `internal/sanitizers.h`. |
| `js/` | The JavaScript API and its types. |
| `test/` | The comparison against a live Ruby. |
| `vendor/`, `build/`, `dist/` | Fetched sources, scratch build directories, and output. None is committed. |

## What goes in

`rake fetch` makes two sparse, shallow clones in `vendor/`:

- CRuby at the tag `v<pinned version>`, for `reg*.c`, `reg*.h`, `enc/unicode.c`, `enc/utf_8.c`, `enc/ascii.c`, `enc/unicode/`, `include/ruby/onigmo.h`, and `re.c`. Ruby 4 tags use dots (`v4.0.10`). Ruby 3 used underscores (`v3_4_1`).
- Onigmo 6.2.0 from `k-takata/Onigmo`, for `st.c` and `st.h` only. CRuby replaces Onigmo's hash table with its own `st.c`, which needs the whole interpreter. The standalone build uses the upstream file.

## How the build works

`rake build` clears `build/onigmo` and copies the sources into it. It then does four things:

1. Adds the files from `src/`.
2. Applies `patches.rb`.
3. Writes `escape.c`, which is the escape step cut from `re.c`.
4. Runs `emcc` with the newest `enc/unicode/<version>` directory on the include path.

### Why patches are needed

Ruby's copy of Onigmo builds standalone only when the macro `RUBY` is undefined. That also flips some behavior. Each patch restores Ruby's choice at one switch.

| File | Patch | Effect | Detected by |
|---|---|---|---|
| `regparse.c` | `ONIGENC_IS_CODE_NAME` is always true. | Group names can contain any character that Ruby allows, such as `-`, a space, or an emoji. | The group-name probes in `test/probe.rb`. |
| `st.c` | Call foreach callbacks with three arguments. | Native C ignores the extra fourth argument. WebAssembly traps with "function signature mismatch" in `onig_names_free`. | Any pattern with a named group. |
| `regparse.c` | Remove `ONIG_SYN_OP2_ESC_U_HEX4` from the Ruby syntax. | Ruby's syntax does not let Onigmo read `\uHHHH`. The escape step already rewrites those escapes. | Nothing. |
| `regexec.c` | Turn off `USE_MATCH_RANGE_MUST_BE_INSIDE_OF_SPECIFIED_RANGE`. | The search range rule differs only when the range ends before the end of the text. `rx_search` never does that. | Nothing. |
| `regint.h` | Turn off `USE_CAPTURE_HISTORY`. | Ruby's syntax has no `(?@…)` group, so Onigmo never records history. | Nothing. |
| `regint.h` | Turn on `USE_UPPER_CASE_TABLE`. | Defines two upper-case tables that no encoding in this build reads. | Nothing. |

The last four patches match Ruby's build configuration. Removing any of them leaves every test green, as a build with one patch removed showed. A new Ruby can still make one of them matter, so keep them. If a patch target moves, the build fails with the file name.

`src/config.h` holds the `wasm32` sizes that Onigmo's configure script would write, and three Ruby macros that Ruby's copy uses outside its `RUBY` blocks.

### The escape step

`Regexp.new` rewrites the source before Onigmo reads it. For example, it turns `\u{1F600}` into UTF-8 bytes and rejects `[\u{D800}]`. This code is in `re.c` between the function `read_escaped_byte` and the function `rb_reg_preprocess`. The build cuts that range into `escape.c` (about 530 lines) with a `#line` directive, so compiler messages point to `re.c`.

`src/escape_shim.h` supplies plain-C versions of the seven Ruby helpers that this range calls. Each helper names the Ruby file that it copies. Only UTF-8 is compiled in, so the US-ASCII branches never run.

If either marker is missing from `re.c`, `escape_step` raises. That means Ruby moved the code, and the cut must be updated by hand.

## C exports

`src/wrapper.c` exports these functions. The JavaScript layer in `js/index.mjs` is their only caller.

| Export | Behavior |
|---|---|
| `rx_init` | Starts Onigmo with the UTF-8 encoding. |
| `rx_compile(pattern, length, options)` | Runs the escape step, then `onig_new` with `ONIG_SYNTAX_RUBY`. Returns a handle, or 0. For an invalid pattern the message is in `rx_message`. After an allocation failure the message is empty and `rx_out_of_memory` returns 1. |
| `rx_search(handle, text, length, start)` | Returns the number of regions, -1 for no match, -2 for an error, or -3 after an allocation failure. Byte offsets go to the buffer at `rx_result`. |
| `rx_names(handle)` | Fills the buffer at `rx_names_data` with one record per name, from `onig_foreach_name`: the addresses of the name's first and last byte, the group count, then the group numbers. Returns the number of ints, or -1 after an allocation failure. |
| `rx_free`, `rx_message`, `rx_ruby_version`, `rx_unicode_version` | Release a handle, read the last error, and read the versions that the build defines. |

The JavaScript layer encodes the subject to UTF-8 and builds two index maps in one pass: UTF-16 index to byte offset, and back. A lone surrogate is one UTF-16 unit and three bytes (U+FFFD). It formats errors as Ruby does: the message, then `/source/` and the option letters `m`, `i`, `x`.

## Tests

`rake test` runs four checks. The first two compare the build with the Ruby that runs the test.

- `test/compare.rb` runs each pattern in `test/corpus/` against 24 subjects and compares the first match, all matches, and group names. It also checks that each pattern in `invalid.txt` fails with the same message.
- `test/probe.rb` runs hand-picked cases where behavior depends on the escape step, on later Ruby engine changes, or on the `start` argument. It includes a pattern nested to the build's depth limit (`PARSE_DEPTH_LIMIT` in `src/wrapper.c`), which the Wasm stack size in the `Rakefile` must hold.
- `test/api.mjs` checks what Ruby has no counterpart for: heap buffers, `free()`, the garbage collector, and argument errors. It runs under `node --expose-gc`.
- `tsc` checks that `js/index.d.mts` accepts the code in `test/types.ts`.

The test aborts unless the running Ruby equals the pin, because the expected values come from that Ruby. The corpus files come from the `spec/` directory of [rubexper](https://github.com/agrberg/rubexper).

## Move to a newer Ruby

1. Run `rake "update[X.Y.Z]"`. It rewrites the Ruby line in `.tool-versions`.
2. Install that Ruby with your version manager.
3. Run `rake`.

Read the first failure and fix it with this table:

| Failure | Cause | Action |
|---|---|---|
| `patch target not found, so the Ruby source changed` | Ruby edited the text that a patch matches. | Read the new text in `vendor/ruby-X.Y.Z/<file>`. Update the patch in `patches.rb`. If Ruby fixed the problem itself, remove the patch. |
| `escape step markers not found, so re.c changed` | Ruby renamed or moved a function. | Find the new start and end of the escape code in `re.c`. Update `ESCAPE_START` and `ESCAPE_END` in the `Rakefile`. |
| Compile error in `escape.c` | The escape code calls a helper that `escape_shim.h` does not have. | Copy the new helper from Ruby and name its source file. |
| `valid cases: ... differences` or `probes: ... differences` | Ruby changed behavior. | Read the printed pairs. Find the cause in the Ruby commits for `re.c`, `regparse.c`, `regcomp.c`, and `regexec.c`. |
| A new `enc/unicode/<version>` directory | Ruby moved to a new Unicode version. | None. The build uses the newest directory. Update the README table. |

Ruby 4.1 is due 2026-12-25. Since 4.0, the engine files changed in about 24 commits for `regexec.c`, 13 for `regparse.c`, and 24 for `regcomp.c`. Some of these change which patterns are valid, so expect differences in `invalid.txt` first.

After a bump, add corpus lines for each changed behavior. Then update the version in `package.json`, the table in the README, and `CHANGELOG.md`.

The weekly workflow `upstream.yml` runs `rake upstream`. It fails when ruby/ruby has a newer stable tag than the pin.

## Release

A tag `vX.Y.Z` that matches `package.json` starts `release.yml`. It runs `rake`, publishes to npm with provenance, and creates a GitHub release with `dist/onigmo.mjs` and `dist/onigmo.wasm`. The release notes come from the matching section of `CHANGELOG.md`. The Emscripten version in the workflows must equal `EMSCRIPTEN_PIN` in the `Rakefile`. In CI, a mismatch aborts the build.
