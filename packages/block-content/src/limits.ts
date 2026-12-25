// What an article may hold, so that one built to slow down or crash its
// reader does no harm (ADR 0007). Set from 18,450 real Leaflet, pckt and
// Offprint articles (October 2026), whose largest values are noted. Fixed,
// not options, until someone needs one.

/** Lists, quotes and tables inside each other. Real: 5. Deeper ones are
 * flattened. */
export const MAX_NESTING = 32;

/** Pieces of formatting in one block of text. Real: 115. Any more are
 * dropped. Footnotes don't count, because dropping one would lose text. */
export const MAX_FORMATTING = 1000;

/** Characters in a link inside text. Real: 825. Longer ones are dropped. */
export const MAX_LINK_LENGTH = 2000;

/** The body's size, in characters. Real: 1.4 million. The same as core's
 * limit on the file a body may be loaded from. */
export const MAX_BODY_SIZE = 5 * 1024 * 1024;

/** The HTML written, in characters: a small body can repeat one long link
 * many times. */
export const MAX_HTML_SIZE = 4 * MAX_BODY_SIZE;

/** Whether a body is over MAX_BODY_SIZE, counting its text, field names and
 * values: about its size as JSON. Stops as soon as it knows, and doesn't
 * recurse, so depth can't overflow the stack. */
export function isTooLarge(body: unknown): boolean {
  let size = 0;
  const waiting: unknown[] = [body];
  while (waiting.length > 0) {
    const value = waiting.pop();
    size += typeof value === "string" ? value.length + 1 : 1;
    if (Array.isArray(value)) {
      if (size + value.length > MAX_BODY_SIZE) return true;
      for (const item of value) waiting.push(item);
    } else if (typeof value === "object" && value !== null) {
      for (const [name, field] of Object.entries(value)) {
        size += name.length + 1;
        waiting.push(field);
      }
    }
    if (size > MAX_BODY_SIZE) return true;
  }
  return false;
}
