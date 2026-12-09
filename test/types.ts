import { load, RegexpError, type Flags, type Match, type Onigmo, type Regex, type Span } from '../js/index.mjs';

const oni: Onigmo = await load();
const flags: Flags = 'ix';
const numericFlags: Flags = 3;
const regex: Regex = oni.compile('(?<y>\\d+)', flags);
oni.compile('a', numericFlags);
const match: Match | null = regex.match('a1', 0);
const span: Span | null | undefined = match?.offsets[1];
const names: Record<string, number[]> = regex.names;
for (const found of regex.matchAll('a1b2')) found.offsets[0];
const error: RegexpError = new RegexpError('x');
regex.free();
export { span, names, error };
