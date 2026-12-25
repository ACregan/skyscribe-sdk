import { blocks, isBlock, readBlob, type BlobRef, type Block } from "./blocks.js";
import type { BlockContext } from "./context.js";
import { convertLeaflet } from "./leaflet.js";
import { convertOffprint } from "./offprint.js";
import { convertPckt } from "./pckt.js";

export interface Format {
  /** The body's field that holds its blocks. */
  blocks: string;
  /** The field that names a separate file of them, which some long
   * Documents have instead. */
  file: string;
  convert(body: Block, ctx: BlockContext): string;
}

// By the body's $type.
const FORMATS = new Map<unknown, Format>([
  ["pub.leaflet.content", { blocks: "pages", file: "blobPages", convert: convertLeaflet }],
  ["blog.pckt.content", { blocks: "items", file: "blob", convert: convertPckt }],
  ["app.offprint.content", { blocks: "items", file: "blob", convert: convertOffprint }],
]);

/** A body in a format this package knows, and where its blocks are: in it
 * (`complete`), in a separate `file`, or nowhere. Null for anything else. */
export function readBody(
  value: unknown,
): { body: Block; format: Format; complete: boolean; file: BlobRef | null } | null {
  const format = isBlock(value) ? FORMATS.get(value.$type) : undefined;
  if (!isBlock(value) || !format) return null;
  const complete = blocks(value[format.blocks]).length > 0;
  return { body: value, format, complete, file: complete ? null : readBlob(value[format.file]) };
}
