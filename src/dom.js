/** Builds an element. Text is always set as text, because file names can contain anything. */
export function make(tag, { text, ...properties } = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties);
  if (text !== undefined) element.textContent = text;
  element.append(...children);
  return element;
}

export function makeButton(text, onClick, properties = {}) {
  const button = make('button', { type: 'button', text, ...properties });
  button.addEventListener('click', onClick);
  return button;
}

export const plural = (count, word) => `${count.toLocaleString('en-IN')} ${word}${count === 1 ? '' : 's'}`;

export const day = (seconds) => new Date(seconds * 1000)
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
