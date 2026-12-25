import { linkCardEmbed } from "@skyscribe-sdk/core";
import {
  blocks,
  bskyPostUrl,
  codeBlock,
  escapeHtml,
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
import type { BlockContext } from "./context.js";

// Leaflet (`content.$type = "pub.leaflet.content"`): `pages`, each a
// linear document (blocks top to bottom) or a free-form canvas (blocks
// placed by x/y). The first page is the post; the others are pages it
// links to, so they're added after it.

export function convertLeaflet(content: Block, ctx: BlockContext): string {
  const pages = blocks(content.pages);
  return pages
    .map((page, i) => {
      if (i > 0) ctx.change("page");
      const html = renderPage(page, ctx);
      return i > 0 && html ? `<hr>${html}` : html;
    })
    .join("");
}

function renderPage(page: Block, ctx: BlockContext): string {
  let wrappers = blocks(page.blocks);
  if (kindOf(page) === "canvas") {
    ctx.change("canvas");
    const at = (b: Block, axis: "x" | "y") =>
      typeof b[axis] === "number" ? (b[axis] as number) : 0;
    wrappers = [...wrappers].sort(
      (a, b) => at(a, "y") - at(b, "y") || at(a, "x") - at(b, "x"),
    );
  }
  return wrappers
    .map((wrapper) => (isBlock(wrapper.block) ? wrapper.block : null))
    .filter((block): block is Block => block !== null)
    .map((block) => renderBlock(block, ctx))
    .join("");
}

function renderBlock(block: Block, ctx: BlockContext): string {
  switch (kindOf(block)) {
    case "text": {
      const html = ctx.text(block.plaintext, block.facets);
      return html ? `<p>${html}</p>` : "";
    }
    case "header": {
      const level =
        typeof block.level === "number"
          ? Math.min(Math.max(Math.round(block.level), 1), 6)
          : 2;
      const html = ctx.text(block.plaintext, block.facets);
      return html ? `<h${level}>${html}</h${level}>` : "";
    }
    case "blockquote": {
      const html = ctx.text(block.plaintext, block.facets);
      return html ? `<blockquote><p>${html}</p></blockquote>` : "";
    }
    case "code":
      return codeBlock(str(block.plaintext), block.language);
    case "horizontalRule":
      return "<hr>";
    case "unorderedList":
      return renderList(block, "ul", ctx);
    case "orderedList":
      return renderList(block, "ol", ctx);
    case "image":
      return renderImage(block, ctx);
    case "imageGallery": {
      ctx.change("gallery");
      return blocks(block.images)
        .map((image) => renderImage(image, ctx))
        .join("");
    }
    case "website": {
      // A link card, from the details Leaflet stored with it.
      const blob = readBlob(block.previewImage);
      const card = linkCardEmbed(str(block.src) || str(block.url), {
        title: str(block.title),
        description: str(block.description),
        image: blob ? ctx.image(blob) : undefined,
      });
      return card ? ctx.embed(card) : "";
    }
    case "iframe":
      return ctx.media(block.url);
    case "bskyPost": {
      const uri = isBlock(block.postRef) ? block.postRef.uri : null;
      return ctx.bluesky(uri, bskyPostUrl(uri));
    }
    case "math":
      ctx.change("math");
      return codeBlock(str(block.tex), "latex");
    case "button": {
      const url = webUrl(block.url);
      if (!url) return "";
      ctx.change("button");
      return linkParagraph(url, str(block.text));
    }
    case "html":
      // HTML the author typed: anything at all, so off by default.
      return ctx.rawHtml(str(block.html));
    case "page":
      // A link to one of the post's other pages, which are added at the end.
      return "";
    default: {
      // Polls, sign-up forms, drawings and other apps' blocks. Keep any
      // text they carry.
      ctx.change("unsupportedBlock");
      const html = ctx.text(block.plaintext, block.facets);
      return html ? `<p>${html}</p>` : "";
    }
  }
}

function renderImage(block: Block, ctx: BlockContext): string {
  const blob = readBlob(block.image);
  if (!blob) {
    ctx.change("image");
    return "";
  }
  const caption = str(block.caption).trim();
  return imageHtml(
    ctx.image(blob),
    block.alt,
    caption ? escapeHtml(caption) : undefined,
  );
}

// List items hold one block (`content`) and may nest a list (`children`,
// or `unorderedListChildren`/`orderedListChildren` for the other kind).
// An item with `checked` makes the list a checklist.
function renderList(block: Block, tag: "ul" | "ol", ctx: BlockContext): string {
  const items = blocks(block.children);
  if (items.length === 0) return "";
  const start =
    tag === "ol" &&
    typeof block.startIndex === "number" &&
    block.startIndex !== 1
      ? ` start="${Math.round(block.startIndex)}"`
      : "";
  const html = items
    .map((item) => {
      const content = isBlock(item.content)
        ? inlineOf(renderBlock(item.content, ctx))
        : "";
      const nested = [
        renderList({ children: item.children }, tag, ctx),
        renderList({ children: item.unorderedListChildren }, "ul", ctx),
        renderList({ children: item.orderedListChildren }, "ol", ctx),
      ].join("");
      const checked =
        typeof item.checked === "boolean" ? item.checked : undefined;
      return listItem(content, nested, checked);
    })
    .join("");
  return `<${tag}${start}>${html}</${tag}>`;
}
