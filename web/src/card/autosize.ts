import { tick } from 'svelte';

/**
 * Grows a textarea with its text, so long text wraps instead of scrolling.
 * Pass the bound text as the parameter: the height is measured again once the
 * new value is in the DOM.
 */
export function autosize(node: HTMLTextAreaElement, _text: string) {
  const fit = () => {
    node.style.height = 'auto';
    node.style.height = `${node.scrollHeight}px`;
  };
  const fitSoon = () => void tick().then(fit);
  node.addEventListener('input', fit);
  fitSoon();
  return {
    update: fitSoon,
    destroy: () => node.removeEventListener('input', fit),
  };
}
