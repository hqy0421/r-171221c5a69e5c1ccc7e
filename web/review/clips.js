import { excerpt, lineAt, rangeWithin, splitLines } from '../document/text.js';

export class ProofClips {
  #entries = new Map();
  #serial = 0;

  collect(section, workingText, selection) {
    const range = rangeWithin(workingText, selection.start, selection.end);
    const value = workingText.slice(range.start, range.end);
    if (!value) return null;
    const location = lineAt(splitLines(workingText), range.start);
    const entry = Object.freeze({
      id: 'clip-' + ++this.#serial,
      section: section.id,
      title: section.title,
      revision: section.revision,
      from: range.start,
      to: range.end,
      line: location.index + 1,
      text: value,
      surroundings: excerpt(workingText, range.start, range.end)
    });
    this.#entries.set(entry.id, entry);
    return entry;
  }

  get(id) {
    return this.#entries.get(id) || null;
  }

  remove(id) {
    return this.#entries.delete(id);
  }

  list() {
    return [...this.#entries.values()].reverse();
  }

  locate(manuscript, clip) {
    const section = manuscript.find(clip.section);
    const range = rangeWithin(section.text, clip.from, clip.to);
    return {
      section,
      range,
      line: section.text.slice(0, range.start).split('\n').length,
      matches: section.text.slice(range.start, range.end) === clip.text
    };
  }

  evidence(manuscript) {
    return this.list().map((clip) => {
      const located = this.locate(manuscript, clip);
      return {
        ...clip,
        currentRevision: located.section.revision,
        currentText: located.section.text.slice(located.range.start, located.range.end),
        locator: located.range,
        matches: located.matches
      };
    });
  }

  snapshot() {
    return this.list().reverse().map((clip) => ({ ...clip }));
  }

  restore(entries) {
    this.#entries.clear();
    this.#serial = 0;
    for (const entry of entries) {
      const restored = Object.freeze({ ...entry });
      this.#entries.set(restored.id, restored);
      const ordinal = Number(String(restored.id).replace(/^clip-/, ''));
      if (Number.isSafeInteger(ordinal)) this.#serial = Math.max(this.#serial, ordinal);
    }
  }
}

export async function copyExcerpt(clipboard, value) {
  if (!value) return false;
  try {
    await clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}
