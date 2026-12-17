import { PROFANITY } from "../lang/profanity.js";
import { CHAT_FILTER } from "../config.js";

/*
|--------------------------------------------------------------------------
| Chat filter
|--------------------------------------------------------------------------
| Finds a blocked word in a chat message. Catches words spelled around the
| filter (f*ck, sh1t, $h!t, fuuuck, FuCk, "fuck!") and words glued to others
| (motherfucking, fuckface). Your own blocked and allowed words come from
| Nerd Settings → Chat filter.
*/

const LEET = /** @type {Record<string, string>} */ ({ 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g", "@": "a", $: "s", "!": "i", "|": "i", "€": "e" });

/** Lowercase, no accents (é → e), leetspeak to letters. @param {string} s */
function norm(s) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[01345789@$!|€]/g, (c) => LEET[c] ?? c);
}
/** Split into words: letters, digits, leet symbols and * */
const WORD = /[\p{L}\p{N}*@$!|€]+/gu;
/** "fuck!" and "!!shit" → the ! at the ends is punctuation, not an i */
const trimPunct = (/** @type {string} */ t) => t.replace(/^[!|]+|[!|]+$/g, "");

/** Words that are bad even glued to others: motherfucking, fuckface, shitty, bitchass */
const STARTS = ["fuck", "shit", "bitch", "nigger", "nigga", "faggot", "cunt", "whore", "slut", "motherf"];
const CONTAINS = ["fuck", "motherf"];

/** @type {{key: string, words: Set<string>, phrases: string[], other: string[], allowed: Set<string>} | undefined} */
let cache;

/** @param {string} list comma-separated @returns {string[]} */
const splitList = (list) =>
  String(list ?? "")
    .split(/[,\n]/)
    .map((w) => w.trim())
    .filter(Boolean);

function compiled() {
  const key = `${CHAT_FILTER.blocked}\u0000${CHAT_FILTER.allowed}`;
  if (cache?.key === key) return cache;
  const words = new Set();
  /** @type {string[]} */ const phrases = [];
  /** @type {string[]} */ const other = [];
  const allowed = new Set(splitList(CHAT_FILTER.allowed).map(norm));
  for (const raw of [...PROFANITY, ...splitList(CHAT_FILTER.blocked)]) {
    const w = raw.trim();
    if (!w || allowed.has(norm(w))) continue;
    // "n1g3r", "sh1t": leetspeak is turned into letters anyway, and these would
    // block real words ("Niger"). Number-only ones like 1488 stay.
    if (/\p{L}/u.test(w) && /[01345789@$|]/.test(w)) continue;
    // Japanese, Chinese, Korean…: no spaces between words, so look for it anywhere
    if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u3130-\u318f\u0600-\u06ff]/.test(w)) other.push(w.toLowerCase());
    else if (/[^\p{L}\p{N}*@$!|€]/u.test(w)) {
      const parts = norm(w).match(WORD) ?? [];
      if (parts.some((x) => x.length > 1)) phrases.push(parts.join(" ")); // not "8=D" → "b d"
    }
    else words.add(norm(w));
  }
  return (cache = { key, words, phrases, other, allowed });
}

/** fuuuuck → fuck and fuuck, so stretched words are caught @param {string} t */
const stretched = (t) => (/(.)\1\1/.test(t) ? [t, t.replace(/(.)\1{2,}/g, "$1"), t.replace(/(.)\1{2,}/g, "$1$1"), t.replace(/(.)\1+/g, "$1")] : [t]);

/**
 * The first blocked word in the message, as the player typed it, or undefined.
 * @param {string} message
 */
export function findBadWord(message) {
  const c = compiled();
  const lower = message.toLowerCase();
  for (const w of c.other) if (lower.includes(w)) return w;

  const raw = (message.match(WORD) ?? []).map(trimPunct).filter(Boolean);
  const words = raw.map(norm);
  // multi-word ones: "kill yourself", "son of a bitch"
  if (c.phrases.length) {
    const joined = ` ${words.join(" ")} `;
    for (const p of c.phrases) if (p && joined.includes(` ${p} `)) return p;
  }
  const spelled = CHAT_FILTER.spelledAround;
  for (let i = 0; i < words.length; i++) {
    const original = raw[i];
    const t = spelled ? words[i] : original.toLowerCase();
    if (c.allowed.has(t) || c.allowed.has(norm(original))) continue;
    const forms = spelled ? stretched(t) : [t];
    for (const f of forms) {
      if (c.words.has(f)) return original;
      if (spelled && f.includes("*") && f.replace(/\*/g, "").length >= 2) {
        // f*ck, sh*t, f**k: a * stands for one letter
        const re = new RegExp(`^${f.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "\\p{L}")}$`, "u");
        for (const w of c.words) if (w.length === f.length && re.test(w)) return original;
      }
      if (spelled && (STARTS.some((s) => f.startsWith(s)) || CONTAINS.some((s) => f.includes(s)))) return original;
    }
  }
  return undefined;
}
