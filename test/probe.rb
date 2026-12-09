# Hand-picked patterns where Ruby behavior depends on re.c or on Ruby's Onigmo changes.
require_relative 'ruby_side'

BMP_A = "\\" 'u0041' # a literal backslash-u escape for "A"
NEL = [0x85].pack('U') # U+0085, a control character that is not ASCII
X = Regexp::EXTENDED
probes = [
  ['(?~abc)', 'xabcx'], ['a\Kb', 'ab'], ['(?>a++)\h{2}', 'aaff'], ['\p{Emoji}', "🫩"], ['(?<ä>x)\k<ä>', 'xx'],
  ['(?i)straße', 'STRASSE'], ['\X', "👨‍👩‍👧x"], ['\R', "\r\n"], ['(?<n>a)(b)', 'ab'], ['\d{4}-\d{2}', '2024-13'],
  [BMP_A, 'A'], [BMP_A, 'u0041'], ['\u{1F600}', "😀"], ['\u{41 42}', 'AB'], ['A\u{41 42}', 'AAB'], ['[\u{1F600}-\u{1F64F}]', "🙂"],
  ['[\u{D800}]', 'a'], ['\u{110000}', 'a'], ['\u{}', 'a'], ['\u12', 'a'],
  ['\x41', 'A'], ['\xE3\x81\x82', 'あ'], ['\xE3\x81', 'a'], ['\x', 'x'], ['\101', 'A'], ['\0', "\0"], ['\1(a)', 'a'],
  ['(?<a-b>x)\k<a-b>', 'xx'], ['(?<a b>x)', 'x'], ['(?<😀>x)\k<😀>', 'xx'], ['(?<1a>x)', 'x'],
  ['x*', '😀a'], ['', 'a😀'], ['(?<=😀)a', '😀a'], ['\G\d', '123a4'], ['$', "a\nb\n"],
  ['\cA\C-a', "\x01\x01"], ['\M-a', 'a'], ['\C-', 'a'], ['(?#\x)a', 'a'], ['(?#\x', 'a'],
  ["a # \\x\nb", 'ab', X], ["(?x: a # \\u{zz}\n) b", 'a b'], ["a(?x) # \\x\nb", 'ab'], ['[#]\x', 'x', X],
  # Ruby passes only the i, x, m bits to Onigmo, so bit 16 (fixed encoding) must not change matching.
  ['a|ab', 'ab', 16], ['a|ab', 'ab', 0], ['é', 'é', 16],
  ['a b', 'ab', 'x'], ['a.b', "a\nb", 'm'], ['A', 'a', 'i'], ['a b', 'AB', 'xi'],
  # The error text quotes the source: Ruby escapes "/", non-printable and non-ASCII characters.
  ['é/(', ''], [NEL + '(', ''], [NEL + '/(', ''], ['😀/(', ''], ['\/(', ''], ["a\tb/(", ''], ["a\x01/(", ''], ['(', '', 'mix'],
  ['(', '', 'm'], ['(', '', 'xi'], ['(', '', 6], ["é\nÿ(", ''],
  ["a\r/(", ''], ["a\v\f/(", ''], ["a\x7f(", ''], ['a/\\', ''], ['é/\\é(', ''],
  # Onigmo parses nested groups recursively, so the Wasm stack must hold the deepest pattern that the build accepts.
  ["(?:" * 499 + 'a' + ')' * 499, 'a'],
  # Group names may hold any character, including the separators of the wire format.
  ['(?<__proto__>x)', 'x'], ["(?<a\nb>x)", 'x'], ["(?<a\tb>x)", 'x'], ['(?<a,b>x)', 'x'], ["(?<a\0b>x)", 'x'], ['(?<a>x)(?<a>y)', 'xy'],
  # start counts characters from the end when negative, truncates a fraction, and clamps a large value.
  *[1, 1.5, -1, -2, -5, 10].map { |start| ['a', 'xaxa', 0, start] }, ['x', 'xaxa', 0, -1.5],
  ['x*', 'ab', 0, 10], ['x*', 'ab', 0, -3],
  # A negative start counts characters, so it never lands inside a surrogate pair.
  ['.', '😀a', 0, -2], ['.', '😀a', 0, -1], ['.', 'a😀b', 0, -2], ['.', '😀a', 0, -3],
]
input = probes.map { |source, subject, options, start| { source:, options: options || 0, subject:, start: }.compact }
results = RubySide.run_wasm(input)

diffs = input.zip(results).count do |c, wasm|
  ruby = RubySide.answer(c[:source], c[:options], c[:subject], c[:start])
  same = ruby == wasm
  show = ->(r) { r[:error] ? "error: #{r[:error][0, 34]}" : r[:match].inspect }
  puts format('%-4s %-26s %-12s ruby=%-42s wasm=%s', same ? 'same' : 'DIFF', c[:source].inspect[0, 40], c[:subject].inspect[0, 40],
              show[ruby], show[wasm])
  !same
end
puts "probes: #{probes.size}, differences: #{diffs}"
exit(diffs.zero? ? 0 : 1)
