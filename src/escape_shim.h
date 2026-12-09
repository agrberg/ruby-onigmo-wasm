/*
 * Plain-C stand-ins for the Ruby helpers that the escape step in re.c calls.
 * Each body copies the Ruby definition in the file named above it.
 * Only UTF-8 is compiled in, so the US-ASCII branch of the escape step never runs.
 */
#include <alloca.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "onigmo.h"

typedef const OnigEncodingType rb_encoding;
typedef char onig_errmsg_buffer[ONIG_MAX_ERROR_MESSAGE_LEN];

/* Ruby passes a String; the escape step only appends to it. */
typedef struct escape_buf {
  char *ptr;
  size_t len;
  size_t cap;
  int failed; /* set when realloc fails; later appends do nothing */
} *VALUE;

static void rb_str_buf_cat(VALUE buf, const char *p, long len) {
  if (buf->failed) return;
  if (buf->len + len > buf->cap) {
    size_t cap = (buf->len + len) * 2;
    char *grown = realloc(buf->ptr, cap);
    if (!grown) {
      buf->failed = 1;
      return;
    }
    buf->ptr = grown;
    buf->cap = cap;
  }
  memcpy(buf->ptr + buf->len, p, len);
  buf->len += len;
}

/* re.c */
#define errcpy(err, msg) strlcpy((err), (msg), ONIG_MAX_ERROR_MESSAGE_LEN)

/* include/ruby/internal/memory.h */
#define ALLOCA_N(type, n) ((type *)alloca(sizeof(type) * (n)))

/* include/ruby/internal/encoding/encoding.h */
#define rb_enc_mbmaxlen(enc) ONIGENC_MBC_MAXLEN(enc)
#define MBCLEN_CHARFOUND_P(ret) ONIGENC_MBCLEN_CHARFOUND_P(ret)
#define MBCLEN_CHARFOUND_LEN(ret) ONIGENC_MBCLEN_CHARFOUND_LEN(ret)
#define MBCLEN_INVALID_P(ret) ONIGENC_MBCLEN_INVALID_P(ret)
#define MBCLEN_NEEDMORE_P(ret) ONIGENC_MBCLEN_NEEDMORE_P(ret)
#define rb_utf8_encoding() ONIG_ENCODING_UTF8
#define rb_is_usascii_enc(enc) 0

/* encoding.c */
static int rb_enc_precise_mbclen(const char *p, const char *e, rb_encoding *enc) {
  int n;
  if (e <= p)
    return ONIGENC_CONSTRUCT_MBCLEN_NEEDMORE(1);
  n = ONIGENC_PRECISE_MBC_ENC_LEN(enc, (UChar *)p, (UChar *)e);
  if (e - p < n)
    return ONIGENC_CONSTRUCT_MBCLEN_NEEDMORE(n - (int)(e - p));
  return n;
}

/* include/ruby/internal/ctype.h */
static inline int rb_isspace(int c) { return c == ' ' || ('\t' <= c && c <= '\r'); }
#define ISSPACE rb_isspace

/* util.c */
static const signed char ruby_digit36_to_number_table[] = {
    /*     0  1  2  3  4  5  6  7  8  9  a  b  c  d  e  f */
    /*0*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
    /*1*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
    /*2*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
    /*3*/  0, 1, 2, 3, 4, 5, 6, 7, 8, 9,-1,-1,-1,-1,-1,-1,
    /*4*/ -1,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,
    /*5*/ 25,26,27,28,29,30,31,32,33,34,35,-1,-1,-1,-1,-1,
    /*6*/ -1,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,
    /*7*/ 25,26,27,28,29,30,31,32,33,34,35,-1,-1,-1,-1,-1,
    /*8*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
    /*9*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
    /*a*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
    /*b*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
    /*c*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
    /*d*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
    /*e*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
    /*f*/ -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
};

static unsigned long ruby_scan_digits(const char *str, ssize_t len, int base, size_t *retlen, int *overflow) {
  const char *start = str;
  unsigned long ret = 0, x;
  unsigned long mul_overflow = (~(unsigned long)0) / base;

  *overflow = 0;

  if (!len) {
    *retlen = 0;
    return 0;
  }

  do {
    int d = ruby_digit36_to_number_table[(unsigned char)*str++];
    if (d == -1 || base <= d) {
      --str;
      break;
    }
    if (mul_overflow < ret)
      *overflow = 1;
    ret *= base;
    x = ret;
    ret += d;
    if (ret < x)
      *overflow = 1;
  } while (len < 0 || --len);
  *retlen = str - start;
  return ret;
}

static unsigned long ruby_scan_oct(const char *start, size_t len, size_t *retlen) {
  int overflow;
  return ruby_scan_digits(start, (ssize_t)len, 8, retlen, &overflow);
}

static unsigned long ruby_scan_hex(const char *start, size_t len, size_t *retlen) {
  int overflow;
  return ruby_scan_digits(start, (ssize_t)len, 16, retlen, &overflow);
}

/* include/ruby/util.h */
#define scan_oct(s, l, e) ((int)ruby_scan_oct((s), (l), (e)))
#define scan_hex(s, l, e) ((int)ruby_scan_hex((s), (l), (e)))

/* pack.c, cut at four bytes: check_unicode_range rejects any code point above 0x10FFFF first. */
#define castchar(from) (char)((from) & 0xff)
static int rb_uv_to_utf8(char buf[6], unsigned long uv) {
  if (uv <= 0x7f) {
    buf[0] = (char)uv;
    return 1;
  }
  if (uv <= 0x7ff) {
    buf[0] = castchar(((uv >> 6) & 0xff) | 0xc0);
    buf[1] = castchar((uv & 0x3f) | 0x80);
    return 2;
  }
  if (uv <= 0xffff) {
    buf[0] = castchar(((uv >> 12) & 0xff) | 0xe0);
    buf[1] = castchar(((uv >> 6) & 0x3f) | 0x80);
    buf[2] = castchar((uv & 0x3f) | 0x80);
    return 3;
  }
  buf[0] = castchar(((uv >> 18) & 0xff) | 0xf0);
  buf[1] = castchar(((uv >> 12) & 0x3f) | 0x80);
  buf[2] = castchar(((uv >> 6) & 0x3f) | 0x80);
  buf[3] = castchar((uv & 0x3f) | 0x80);
  return 4;
}
