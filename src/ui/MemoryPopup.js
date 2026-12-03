import './MemoryPopup.css';

// Glazen popup boven het canvas. Gewone HTML, zonder three.js: de popup krijgt
// een liedje en herinneringen binnen en meldt via onClose dat hij dicht is.
export class MemoryPopup {
  constructor({ onClose, parent = document.body } = {}) {
    this.onClose = onClose;

    this.element = createElement('section', 'memory-popup');
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-labelledby', 'memory-popup-title');
    this.element.hidden = true;

    const closeButton = createElement('button', 'memory-popup__close', '×');
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Sluiten');
    closeButton.addEventListener('click', () => this.close());

    this.title = createElement('h2', 'memory-popup__title');
    this.title.id = 'memory-popup-title';
    this.meta = createElement('p', 'memory-popup__meta');
    this.list = createElement('ul', 'memory-popup__list');

    this.element.append(closeButton, this.title, this.meta, this.list);
    parent.append(this.element);
  }

  open(song, memories) {
    this.title.textContent = song.title;
    this.meta.textContent = `${song.artist} · ${song.year}`;
    this.list.replaceChildren(...memories.map(createMemory));
    this.element.hidden = false;
    this.element.scrollTop = 0;
  }

  close() {
    this.element.hidden = true;
    this.onClose?.();
  }
}

function createMemory({ text, name, age, emotion }) {
  const item = createElement('li', 'memory');
  item.dataset.emotion = emotion; // de CSS kiest hiermee de emotiekleur
  item.append(
    createElement('p', 'memory__text', text),
    createElement('p', 'memory__author', `${name}, ${age} jaar`),
    createElement('p', 'memory__emotion', emotion),
  );
  return item;
}

// textContent in plaats van innerHTML: tekst van bezoekers wordt nooit als HTML uitgevoerd.
function createElement(tag, className, text = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}
