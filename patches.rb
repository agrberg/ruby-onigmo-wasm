# Ruby's copy of Onigmo builds standalone only with RUBY undefined, which also flips some behavior.
# These patches restore Ruby's choice at each such switch.
module Patches
  module_function

  def apply(dir)
    patch dir, 'regparse.c', "#ifndef RUBY\n      ONIG_SYN_OP2_ESC_U_HEX4 |\n#endif", ''
    patch dir, 'regparse.c', "# ifdef RUBY\n#  define ONIGENC_IS_CODE_NAME(enc, c)  TRUE",
          "# if 1\n#  define ONIGENC_IS_CODE_NAME(enc, c)  TRUE"
    patch dir, 'regexec.c', "#ifdef RUBY\n# undef USE_MATCH_RANGE_MUST_BE_INSIDE_OF_SPECIFIED_RANGE",
          "#if 1\n# undef USE_MATCH_RANGE_MUST_BE_INSIDE_OF_SPECIFIED_RANGE"
    patch dir, 'regint.h', "#ifdef RUBY\n# undef USE_CAPTURE_HISTORY", "#if 1\n# undef USE_CAPTURE_HISTORY"
    patch dir, 'regint.h', "\n# define USE_UPPER_CASE_TABLE\n#else /* RUBY */", "\n#else /* RUBY */\n# define USE_UPPER_CASE_TABLE"
    # Onigmo's st_foreach callbacks take three arguments, and WebAssembly traps on a call with four.
    patch dir, 'st.c', 'retval = (*func)(key, curr_entry_ptr->record, arg, 0);',
          'retval = (*(int (*)(st_data_t, st_data_t, st_data_t))func)(key, curr_entry_ptr->record, arg);'
  end

  def patch(dir, name, from, to)
    path = File.join(dir, name)
    text = File.read(path)
    raise "#{name}: patch target not found, so the Ruby source changed: #{from.inspect}" unless text.include?(from)

    File.write(path, text.sub(from) { to })
  end
end
