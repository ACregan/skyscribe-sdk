import { useEffect, useMemo, type HTMLAttributes } from "react";
import { enhanceEmbeds, renderEmbeds, type EmbedClickWindow, type EmbedWindow } from "@skyscribe-sdk/core";

type ScribeContentProps = Omit<HTMLAttributes<HTMLDivElement>, "dangerouslySetInnerHTML"> & {
  html: string;
  /** Show Embeds (videos, music, Bluesky posts, link cards) as players.
   * Default true; false leaves them as the links they're stored as. */
  embeds?: boolean;
  /** Show video and music Embeds as Posters that load their player when
   * clicked (ADR 0080). Default true; false loads every player with the
   * page. */
  clickToLoad?: boolean;
  /** Your HTML sanitiser (for example DOMPurify), run after Embeds are
   * rendered and before the HTML goes into the page. Pass one whenever the
   * Document comes from an account you don't control. Sanitise here, not
   * beforehand: Embed rendering runs after your sanitiser otherwise, and
   * can undo it (ADR 0006). See "Rendering other accounts' Documents" in
   * the docs for a configuration that keeps Embeds. */
  sanitize?: (html: string) => string;
};

export function ScribeContent({ html, className, embeds = true, clickToLoad = true, sanitize, ...props }: ScribeContentProps) {
  const rendered = useMemo(() => {
    const withEmbeds = embeds ? renderEmbeds(html, { clickToLoad }) : html;
    return sanitize ? sanitize(withEmbeds) : withEmbeds;
  }, [html, embeds, clickToLoad, sanitize]);
  const needsScript =
    embeds && (rendered.includes("data-bluesky-id") || rendered.includes("scribe-embed-poster"));

  // Posters load their player on click; Bluesky's player reports its
  // height (without this it stays 400px).
  useEffect(() => {
    if (!needsScript) return;
    // Effects only run in the browser, where globalThis is the window.
    return enhanceEmbeds(globalThis as unknown as EmbedWindow & EmbedClickWindow);
  }, [needsScript]);

  return (
    <div
      {...props}
      className={className ? `scribe-content ${className}` : "scribe-content"}
      dangerouslySetInnerHTML={{ __html: rendered }}
    />
  );
}
