/**
 * Task notes are markdown, rendered safely: raw HTML is escaped, only safe
 * link schemes are linked, and links open in a new tab without an opener.
 */

import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });

// markdown-it's own validateLink already refuses javascript:, vbscript:, file: and
// most data: URLs; links are further limited to the schemes a task link may use.
const SAFE_LINK = /^(https?:|mailto:|#|\/)/i;
const defaultValidate = md.validateLink.bind(md);
md.validateLink = (url: string) => defaultValidate(url) && SAFE_LINK.test(url.trim());

const renderLinkOpen =
  md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet('rel', 'noopener noreferrer');
  tokens[idx].attrSet('target', '_blank');
  return renderLinkOpen(tokens, idx, options, env, self);
};

/** HTML for a task's notes; empty notes render nothing. */
export function renderMarkdown(src: string | null | undefined): string {
  if (!src || !src.trim()) return '';
  return md.render(src);
}
