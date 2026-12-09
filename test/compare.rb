# Compares the WebAssembly Onigmo with this Ruby on corpus patterns x subjects.
require_relative 'ruby_side'

corpus = ARGV.fetch(0)
lines = ->(name) { File.readlines(File.join(corpus, name), chomp: true).reject(&:empty?) }
subjects = ['', 'a', 'aaa', 'abc', 'ABC', 'xabcx', 'aaff', 'foo bar', "a\nb", '2024-01-05', '2024-13-01',
            'café', '日本語', "😀x", 'a1_', "foo\r\nbar", 'abab', '<a><b>', '(a)', 'x=1, y=22',
            'AB', 'AAB', "\x01\x01", "\0"]
cases = lines['corpus.txt'].map { [_1, 0] } + lines['corpus_x.txt'].map { [_1, Regexp::EXTENDED] }
valid = cases.product(subjects).map { |(source, options), subject| { source:, options:, subject: } }
invalid = lines['invalid.txt'].map { { source: _1, options: 0, subject: '' } }

expected = (valid + invalid).map { |c| RubySide.answer(c[:source], c[:options], c[:subject]) }
actual = RubySide.run_wasm(valid + invalid)

differences = valid.zip(expected, actual).reject { |_, e, a| e == a }
bad_invalid = invalid.zip(expected.last(invalid.size), actual.last(invalid.size)).reject { |_, e, a| e[:error] && e == a }
puts "valid cases: #{valid.size}, differences: #{differences.size}"
differences.first(15).each { |c, e, a| puts "  #{c[:source].inspect} =~ #{c[:subject].inspect}: ruby #{e} wasm #{a}" }
puts "invalid patterns: #{invalid.size}, differences: #{bad_invalid.size}"
bad_invalid.each { |c, e, a| puts "  #{c[:source].inspect}: ruby #{e} wasm #{a}" }
exit(differences.empty? && bad_invalid.empty? ? 0 : 1)
