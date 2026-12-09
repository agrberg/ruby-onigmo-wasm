// Reads [{source, options, subject}] JSON on stdin, prints {match, all, names} or {error} per case.
import { load } from '../js/index.mjs';

const oni = await load();
let input = '';
for await (const chunk of process.stdin) input += chunk;
const out = JSON.parse(input).map(({ source, options, subject, start }) => {
  let regex;
  try {
    regex = oni.compile(source, options);
  } catch (error) {
    return { error: error.message };
  }
  try {
    const first = start === undefined ? regex.match(subject) : regex.match(subject, start);
    return {
      match: first && first.offsets,
      all: start === undefined ? [...regex.matchAll(subject)].map((m) => m.offsets) : null,
      names: regex.names,
    };
  } catch (error) {
    return { error: error.message };
  } finally {
    regex.free();
  }
});
process.stdout.write(JSON.stringify(out));
