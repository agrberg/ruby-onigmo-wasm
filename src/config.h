/* Values that Onigmo's configure script writes, for the wasm32 target. */
#define SIZEOF_INT 4
#define SIZEOF_LONG 4
#define SIZEOF_LONG_LONG 8
#define SIZEOF_VOIDP 4
#define HAVE_STDINT_H 1
#define HAVE_INTTYPES_H 1
#define HAVE_SYS_TYPES_H 1
#define HAVE_UNISTD_H 1
#define HAVE_ALLOCA_H 1
#define HAVE_LIMITS_H 1
#define HAVE_STDARG_PROTOTYPES 1

/* Ruby's copy uses these outside its #ifdef RUBY blocks. Definitions from include/ruby/defines.h. */
#include <stdint.h>
#include <stdbool.h>
#define RB_GNUC_EXTENSION __extension__
#define RB_GNUC_EXTENSION_BLOCK(x) __extension__ ({ x; })
#define UNREACHABLE_RETURN(val) return (val)
