import { linkCardEmbed } from "@skyscribe-sdk/core";
import {
  blocks,
  bskyPostUrl,
  codeBlock,
  escapeHtml,
  heading,
  imageHtml,
  inlineOf,
  isBlock,
  kindOf,
  linkParagraph,
  listItem,
  readBlob,
  str,
  webUrl,
  type Block,
} from "./blocks.js";
import type { BlockContext, BlockWriter } from "./context.js";

// Offprint (`content.$type = "app.offprint.content"`): `items`, a flat list
// of blocks. Lists hold items in `children`, each with one block in
// `content`; quotes hold blocks in `content`.

export function convertOffprint(content: Block, ctx: BlockContext): string {
  return renderBlocks(blocks(content.items), ctx);
}

function renderBlocks(list: Block[], ctx: BlockContext): string {
  return list.map((block) => ctx.block(offprint, block)).join("");
}

const offprint: BlockWriter = {
  parts(block) {
    const kind = kindOf(block);
    if (kind === "blockquote") return blocks(block.content);
    if (!LISTS.has(kind)) return null;
    return blocks(block.children).flatMap((item) => [
      ...(isBlock(item.content) ? [item.content] : []),
      ...nestedList(item, kind),
    ]);
  },
  container(block, ctx) {
    if (LISTS.has(kindOf(block))) return renderList(block, ctx);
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
      const html = ctx.text(block.plaintext, block.facets);
      return html ? `<p>${html}</p>` : "";
    }
    case "heading": {
      const html = ctx.text(block.plaintext, block.facets);
      return heading(block.level, html);
    }
    case "callout": {
      ctx.change("callout");
      const emoji = str(block.emoji).trim();
      const html = ctx.text(block.plaintext, block.facets);
      return html || emoji
        ? `<blockquote><p>${emoji ? `${escapeHtml(emoji)} ` : ""}${html}</p></blockquote>`
        : "";
    }
    case "codeBlock":
      return codeBlock(str(block.code), block.language);
    case "horizontalRule":
      return "<hr>";
    case "image":
      return renderImage(block, ctx);
    case "imageGrid":
    case "imageCarousel":
    case "imageDiff": {
      ctx.change("gallery");
      return blocks(block.images)
        .map((image) =>
          // An entry is an image block, or a bare blob.
          renderImage(readBlob(image) ? { image } : image, ctx),
        )
        .join("");
    }
    case "webBookmark": {
      // A link card, from the details Offprint stored with it.
      const blob = readBlob(block.preview);
      const card = linkCardEmbed(str(block.href), {
        title: str(block.title),
        description: str(block.description),
        image: blob ? ctx.image(blob) : undefined,
      });
      return card ? ctx.embed(card) : "";
    }
    case "webEmbed": {
      const blob = readBlob(block.preview);
      return ctx.media(webUrl(block.href) ?? webUrl(block.embedUrl), {
        title: str(block.title),
        description: str(block.description),
        image: blob ? ctx.image(blob) : undefined,
      });
    }
    case "blueskyPost": {
      const uri = isBlock(block.post) ? block.post.uri : null;
      return ctx.bluesky(uri, bskyPostUrl(uri));
    }
    case "button": {
      const url = webUrl(block.href);
      if (!url) return "";
      ctx.change("button");
      return linkParagraph(url, str(block.text));
    }
    case "mathBlock":
      ctx.change("math");
      return codeBlock(str(block.tex), "latex");
    default: {
      // Components, sign-up forms, other apps' blocks.
      ctx.change("unsupportedBlock");
      const html = ctx.text(block.plaintext, block.facets);
      return html ? `<p>${html}</p>` : "";
    }
  }
}

function renderImage(block: Block, ctx: BlockContext): string {
  const blob = readBlob(block.image);
  const src = blob ? ctx.image(blob) : webUrl(block.src);
  if (!src) {
    ctx.change("missingImage");
    return "";
  }
  const caption = ctx.text(block.caption, block.captionFacets);
  return imageHtml(src, block.alt, caption || undefined);
}

function renderList(block: Block, ctx: BlockContext): string {
  const items = blocks(block.children);
  if (items.length === 0) return "";
  const kind = kindOf(block);
  const tag = LISTS.get(kind);
  const start =
    tag === "ol" && typeof block.start === "number" && block.start !== 1
      ? ` start="${Math.round(block.start)}"`
      : "";
  const html = items
    .map((item) => {
      const content = isBlock(item.content)
        ? inlineOf(ctx.block(offprint, item.content))
        : "";
      const nested = nestedList(item, kind)
        .map((list) => ctx.block(offprint, list))
        .join("");
      return listItem(
        content,
        nested,
        kind === "taskList" ? item.checked === true : undefined,
      );
    })
    .join("");
  return `<${tag}${start}>${html}</${tag}>`;
}

/** An item's nested list, of the same kind, as a list block. */
function nestedList(item: Block, kind: string): Block[] {
  return blocks(item.children).length > 0 ? [{ $type: kind, children: item.children }] : [];
}
