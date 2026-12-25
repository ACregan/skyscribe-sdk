import { linkCardEmbed } from "@skyscribe-sdk/core";
import {
  blocks,
  bskyPostUrl,
  codeBlock,
  heading,
  imageHtml,
  inlineOf,
  isBlock,
  kindOf,
  listItem,
  readBlob,
  str,
  webUrl,
  type Block,
} from "./blocks.js";
import type { BlockContext, BlockWriter } from "./context.js";

// pckt (`content.$type = "blog.pckt.content"`): `items`, a ProseMirror-
// style tree. Containers (lists, quotes, tables) hold their children in
// `content`; settings sit in `attrs`.

export function convertPckt(content: Block, ctx: BlockContext): string {
  return renderBlocks(blocks(content.items), ctx);
}

function renderBlocks(list: Block[], ctx: BlockContext): string {
  return list.map((block) => ctx.block(pckt, block)).join("");
}

function attrs(block: Block): Block {
  return isBlock(block.attrs) ? block.attrs : {};
}

const pckt: BlockWriter = {
  parts(block) {
    const kind = kindOf(block);
    const content = blocks(block.content);
    if (kind === "blockquote") return content;
    if (LISTS.has(kind)) return content.flatMap((item) => blocks(item.content));
    if (kind === "table") {
      return content.flatMap((row) => blocks(row.content).flatMap((cell) => blocks(cell.content)));
    }
    return null;
  },
  container(block, ctx) {
    const kind = kindOf(block);
    if (kind === "table") return renderTable(block, ctx);
    if (LISTS.has(kind)) return renderList(block, ctx);
    const html = renderBlocks(blocks(block.content), ctx);
    return html ? `<blockquote>${html}</blockquote>` : "";
  },
  leaf: renderBlock,
};

const LISTS = new Map([
  ["bulletList", "ul"],
  ["orderedList", "ol"],
  ["taskList", "ul"],
]);

function renderBlock(block: Block, ctx: BlockContext): string {
  switch (kindOf(block)) {
    case "text": {
      const html = inlineText(block, ctx);
      return html ? `<p>${html}</p>` : "";
    }
    case "heading": {
      const html = inlineText(block, ctx);
      return heading(block.level, html);
    }
    case "codeBlock":
      return codeBlock(str(block.plaintext), attrs(block).language);
    case "horizontalRule":
      return "<hr>";
    case "hardBreak":
      return "<br>";
    case "image":
      return renderImage(block, ctx);
    case "website": {
      // A link card, from the details pckt stored with it.
      const a = attrs(block);
      const blob = readBlob(block.previewImage) ?? readBlob(a.previewImage);
      const card = linkCardEmbed(str(block.src) || str(a.src) || str(a.url), {
        title: str(block.title) || str(a.title),
        description: str(block.description) || str(a.description),
        image: blob ? ctx.image(blob) : undefined,
      });
      return card ? ctx.embed(card) : "";
    }
    case "iframe":
      return ctx.media(webUrl(block.url) ?? webUrl(attrs(block).src));
    case "blueskyEmbed": {
      const ref = isBlock(block.postRef) ? block.postRef : attrs(block);
      return ctx.bluesky(ref.uri, bskyPostUrl(ref.uri) ?? webUrl(ref.url));
    }
    default: {
      // Galleries (a separate record), note embeds, other apps' blocks.
      ctx.change("unsupportedBlock");
      const html = inlineText(block, ctx);
      return html ? `<p>${html}</p>` : "";
    }
  }
}

// Text is usually `plaintext` + `facets`; a few records instead hold
// inline children (text and hard breaks) in `content`.
function inlineText(block: Block, ctx: BlockContext): string {
  if (typeof block.plaintext === "string") {
    return ctx.text(block.plaintext, block.facets);
  }
  return blocks(block.content)
    .map((child) =>
      kindOf(child) === "hardBreak"
        ? "<br>"
        : ctx.text(child.plaintext, child.facets),
    )
    .join("");
}

function renderImage(block: Block, ctx: BlockContext): string {
  const a = attrs(block);
  const blob = readBlob(a.blob);
  const src = blob ? ctx.image(blob) : webUrl(a.src);
  if (!src) {
    ctx.change("missingImage");
    return "";
  }
  return imageHtml(src, a.alt);
}

// Items (listItem, or taskItem with `checked`) hold blocks: their first
// text block is the item's text; nested lists follow it; anything else
// is joined into the text with line breaks.
function renderList(block: Block, ctx: BlockContext): string {
  const items = blocks(block.content);
  if (items.length === 0) return "";
  const tag = LISTS.get(kindOf(block));
  const startValue = attrs(block).start;
  const start =
    tag === "ol" && typeof startValue === "number" && startValue !== 1
      ? ` start="${Math.round(startValue)}"`
      : "";
  const html = items
    .map((item) => {
      const parts = blocks(item.content);
      const isList = (b: Block) => LISTS.has(kindOf(b));
      const inline = parts
        .filter((b) => !isList(b))
        .map((b) => inlineOf(ctx.block(pckt, b)))
        .filter(Boolean)
        .join("<br>");
      const nested = renderBlocks(parts.filter(isList), ctx);
      const checked =
        kindOf(item) === "taskItem" ? item.checked === true : undefined;
      return listItem(inline, nested, checked);
    })
    .join("");
  return `<${tag}${start}>${html}</${tag}>`;
}

// Merged cells aren't kept (skyscribe.app's editor has none), so colspan
// and rowspan are left out; a header cell stays a header cell.
function renderTable(block: Block, ctx: BlockContext): string {
  const rows = blocks(block.content)
    .map((row) => {
      const cells = blocks(row.content)
        .map((cell) => {
          const tag = kindOf(cell) === "tableHeader" ? "th" : "td";
          const html = blocks(cell.content)
            .map((b) => inlineOf(ctx.block(pckt, b)))
            .filter(Boolean)
            .join("<br>");
          return `<${tag}>${html}</${tag}>`;
        })
        .join("");
      return cells ? `<tr>${cells}</tr>` : "";
    })
    .join("");
  return rows ? `<table><tbody>${rows}</tbody></table>` : "";
}
