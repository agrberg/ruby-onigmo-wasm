# Computes what Ruby answers for a case, in the shape that test/run.mjs prints.
# Error messages quote the source in the default external encoding, so pin the one that the build matches.
Encoding.default_external = Encoding::UTF_8

module RubySide
  module_function

  def utf16(text, byte_offset)
    text.byteslice(0, byte_offset).encode('UTF-16LE').bytesize / 2
  end

  def offsets(text, md)
    (0...md.size).map { |i| md.begin(i) && [utf16(text, md.byteoffset(i)[0]), utf16(text, md.byteoffset(i)[1])] }
  end

  # Ruby 4.0.10 returns BINARY keys from named_captures for non-ASCII names.
  def answer(source, options, subject, start = nil)
    regex = Regexp.new(source, options)
    first = start ? regex.match(subject, start) : regex.match(subject)
    all = start ? nil : subject.to_enum(:scan, regex).map { offsets(subject, Regexp.last_match) }
    { match: first && offsets(subject, first), all:, names: regex.named_captures.transform_keys { _1.dup.force_encoding(Encoding::UTF_8) } }
  rescue RegexpError => e
    { error: e.message }
  end

  def run_wasm(cases)
    require 'json'
    require 'open3'
    out, status = Open3.capture2('node', File.join(__dir__, 'run.mjs'), stdin_data: JSON.generate(cases))
    abort 'node failed' unless status.success?
    JSON.parse(out, symbolize_names: true).map { |r| r[:names] ? r.merge(names: r[:names].transform_keys(&:to_s)) : r }
  end
end
