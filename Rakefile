require 'fileutils'
require 'zlib'
require 'open3'
require_relative 'patches'

RUBY_PIN = File.read('.tool-versions')[/^ruby (\S+)/, 1]
RUBY_SRC = "vendor/ruby-#{RUBY_PIN}".freeze
EMSCRIPTEN_PIN = '7.0.2'.freeze
# Onigmo parses nested groups recursively. The default 64 KB stack overflows near 450 levels, and wrapper.c allows 500.
STACK_SIZE = 262_144
# Ruby replaces Onigmo's hash table with its own st.c, so the standalone build takes upstream's.
ONIGMO_TAG = 'Onigmo-6.2.0'.freeze
ONIGMO_SRC = "vendor/#{ONIGMO_TAG}".freeze
ENGINE_FILES = %w[regcomp.c regexec.c regparse.c regenc.c regerror.c regsyntax.c
                  enc/unicode.c enc/utf_8.c enc/ascii.c].freeze

# Regexp.new rewrites escapes such as \u{…} in re.c before Onigmo sees the pattern.
ESCAPE_START = "static int\nread_escaped_byte(".freeze
ESCAPE_END = "static VALUE\nrb_reg_preprocess(".freeze

def escape_step(re_c)
  text = File.read(re_c)
  start = text.index(ESCAPE_START)
  stop = start && text.index(ESCAPE_END, start)
  raise "#{re_c}: escape step markers not found, so re.c changed" unless start && stop && start < stop

  %(#line #{text[0...start].count("\n") + 1} "re.c"\n#{text[start...stop]})
end

def warn_if_emscripten_differs
  version = `emcc --version`[/\d+\.\d+\.\d+/]
  return if version == EMSCRIPTEN_PIN

  message = "Emscripten #{version} is not the pinned #{EMSCRIPTEN_PIN}"
  ENV['CI'] ? abort(message) : warn("#{message}; the build may differ")
end

def sparse_clone(url, tag, dir, paths)
  unless File.directory?(dir)
    sh 'git', 'clone', '--quiet', '--depth', '1', '--branch', tag, '--filter=blob:none', '--sparse', url, dir
  end
  sh 'git', '-C', dir, 'sparse-checkout', 'set', '--no-cone', *paths
end

desc 'Fetch the Ruby and Onigmo sources into vendor/'
task :fetch do
  sparse_clone 'https://github.com/ruby/ruby.git', "v#{RUBY_PIN}", RUBY_SRC,
               %w[/re.c /reg*.c /reg*.h /enc/unicode.c /enc/utf_8.c /enc/ascii.c /enc/unicode/ /include/ruby/onigmo.h]
  sparse_clone 'https://github.com/k-takata/Onigmo.git', ONIGMO_TAG, ONIGMO_SRC, %w[/st.c /st.h]
end

desc 'Build dist/onigmo.mjs and dist/onigmo.wasm with emcc'
task build: :fetch do
  warn_if_emscripten_differs
  dir = 'build/onigmo'
  FileUtils.rm_rf dir
  FileUtils.mkdir_p [dir, 'dist']
  FileUtils.cp Dir["#{RUBY_SRC}/reg*.{c,h}"], dir
  FileUtils.cp "#{RUBY_SRC}/include/ruby/onigmo.h", dir
  FileUtils.cp %W[#{ONIGMO_SRC}/st.c #{ONIGMO_SRC}/st.h], dir
  FileUtils.mkdir_p "#{dir}/enc"
  FileUtils.cp %W[#{RUBY_SRC}/enc/unicode.c #{RUBY_SRC}/enc/utf_8.c #{RUBY_SRC}/enc/ascii.c], "#{dir}/enc"
  unicode = Dir["#{RUBY_SRC}/enc/unicode/*"].max_by { Gem::Version.new(File.basename(_1)) }
  FileUtils.cp_r 'src/.', dir
  Patches.apply(dir)
  File.write("#{dir}/escape.c", escape_step("#{RUBY_SRC}/re.c"))
  sh 'emcc', '-O2', "-I#{dir}", "-I#{unicode}", '-include', "#{dir}/config.h",
     "#{dir}/wrapper.c", *ENGINE_FILES.map { "#{dir}/#{_1}" }, "#{dir}/st.c",
     "-DRX_RUBY_VERSION=#{RUBY_PIN}", "-DRX_UNICODE_VERSION=#{File.basename(unicode)}",
     '-o', 'dist/onigmo.mjs', '-sMODULARIZE', '-sEXPORT_ES6', '-sALLOW_MEMORY_GROWTH', "-sSTACK_SIZE=#{STACK_SIZE}",
     '-sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP32,UTF8ToString', '-sEXPORTED_FUNCTIONS=_malloc,_free'
  wasm = File.binread('dist/onigmo.wasm')
  puts "Ruby #{RUBY_PIN}, Unicode #{File.basename(unicode)}: dist/onigmo.wasm #{wasm.bytesize} bytes, #{Zlib.gzip(wasm).bytesize} gzip"
end

desc 'Compare the build with this Ruby (CORPUS defaults to test/corpus)'
task test: :build do
  abort "Run the tests on Ruby #{RUBY_PIN}, not #{RUBY_VERSION}" unless RUBY_VERSION == RUBY_PIN
  ruby 'test/compare.rb', ENV.fetch('CORPUS', 'test/corpus')
  ruby 'test/probe.rb'
  sh 'node', '--expose-gc', '--test', 'test/api.mjs'
  sh 'npx', 'tsc', '-p', 'tsconfig.json'
end

desc 'Pin another Ruby: rake update[4.1.0]'
task :update, [:version] do |_, args|
  version = args.fetch(:version) { abort 'Usage: rake update[VERSION]' }
  File.write('.tool-versions', File.read('.tool-versions').sub(/^ruby \S+/) { "ruby #{version}" })
  puts "Pinned Ruby #{version}. Install that Ruby, then run rake. A failed patch or marker names the file that changed."
end

desc 'Exit 1 if ruby/ruby has a newer stable tag than the pin'
task :upstream do
  tags, status = Open3.capture2('git', 'ls-remote', '--tags', 'https://github.com/ruby/ruby.git', 'refs/tags/v*')
  abort 'git ls-remote failed' unless status.success?
  versions = tags.scan(%r{refs/tags/v(\d+\.\d+\.\d+)$}).flatten.map { Gem::Version.new(_1) }
  newest = versions.max
  abort "Ruby #{newest} is newer than the pin #{RUBY_PIN}. Run rake update[#{newest}] and rake." if newest > Gem::Version.new(RUBY_PIN)
  puts "Pin #{RUBY_PIN} is the newest stable Ruby tag."
end

desc 'Print the CHANGELOG.md section for a tag: rake "release_notes[v0.1.0]"'
task :release_notes, [:tag] do |_, args|
  version = args.fetch(:tag).delete_prefix('v')
  # https://agrberg.github.io/rubexper/#%2F%5E%23%23%20%5C%5BVERSION%5C%5D.%2A%3F%28%3F%3D%5E%23%23%20%5C%5B%7C%5Cz%29%2F
  section = File.read('CHANGELOG.md')[/^## \[#{Regexp.escape(version)}\].*?(?=^## \[|\z)/m]
  abort "CHANGELOG.md has no section for #{version}" unless section
  puts section.lines.drop(1).join.strip
end

task default: :test
