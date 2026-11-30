// Inline SVG icons (16 px, colour of the text). No DOM access besides creating the element.
// Symbols for the buttons of the header, of tables and of the tool bar of the graphic.

const ICONS = {
  file: '<path d="M4 1.5h5l3 3V14.5H4z"/><path d="M9 1.5v3h3"/>',
  folder: '<path d="M1.5 4.5h4l1.5 1.5h7.5v7.5h-13z"/>',
  save: '<path d="M2.5 2.5h9l2 2v9h-11z"/><path d="M5 2.5v3.5h5V2.5"/><path d="M5 13.5v-4h6v4"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.5 8.5h5l.5-8.5M7 7v4M9 7v4"/>',
  fullscreen: '<path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9"/>',
  fit: '<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/>',
  zoomIn: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M7 5v4M5 7h4"/>',
  undo: '<path d="M3.5 6.5h6a3.5 3.5 0 0 1 0 7H6"/><path d="M6 3.5L3 6.5l3 3"/>',
  redo: '<path d="M12.5 6.5h-6a3.5 3.5 0 0 0 0 7H10"/><path d="M10 3.5l3 3-3 3"/>',
  bolt: '<path d="M3 13.5L11 5.5"/><circle cx="12" cy="4.5" r="1.8"/>',
  download: '<path d="M8 2.5v8M4.5 7.5L8 11l3.5-3.5M3 13.5h10"/>',
  zoomOut: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M5 7h4"/>',
};

/** Inline SVG icon element for a name of ICONS; an unknown name gives an empty icon. */
export function icon(name) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  return span;
}
