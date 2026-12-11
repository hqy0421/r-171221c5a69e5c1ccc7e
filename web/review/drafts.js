import { normalizeLineBreaks } from '../document/text.js';

const schema = 2;

function validSection(row) {
  return row && typeof row.id === 'string'
    && typeof row.text === 'string'
    && Number.isSafeInteger(row.revision)
    && row.revision >= 0;
}

function validRange(row) {
  return row && Number.isSafeInteger(row.start) && Number.isSafeInteger(row.end)
    && row.start >= 0 && row.end >= 0;
}

function validClip(row) {
  return row && typeof row.id === 'string'
    && typeof row.section === 'string'
    && typeof row.title === 'string'
    && typeof row.text === 'string'
    && Number.isSafeInteger(row.revision)
    && Number.isSafeInteger(row.from)
    && Number.isSafeInteger(row.to)
    && Number.isSafeInteger(row.line)
    && row.from >= 0 && row.to >= 0 && row.line >= 1
    && (row.surroundings === undefined || typeof row.surroundings === 'object');
}

function validApproval(row) {
  return row && typeof row.section === 'string'
    && typeof row.title === 'string'
    && Number.isSafeInteger(row.revision)
    && Number.isSafeInteger(row.ordinal)
    && row.ordinal >= 1;
}

export class DraftShelf {
  #store;
  #prefix;

  constructor(store, prefix = 'composition-desk') {
    this.#store = store;
    this.#prefix = prefix;
  }

  key(id) {
    return this.#prefix + ':draft:' + id;
  }

  write(manuscript, bundle = {}) {
    const clips = Array.isArray(bundle.clips) ? bundle.clips : [];
    const approvals = Array.isArray(bundle.approvals) ? bundle.approvals : [];
    const data = {
      schema,
      id: manuscript.id,
      active: manuscript.activeId,
      savedAt: new Date().toISOString(),
      sections: manuscript.sections().map((section) => ({
        id: section.id,
        revision: section.revision,
        text: section.text
      })),
      clips: clips.map((clip) => ({ ...clip })),
      approvals: approvals.map((approval) => ({ ...approval })),
      range: validRange(bundle.range) ? { ...bundle.range } : null
    };
    try {
      this.#store.setItem(this.key(manuscript.id), JSON.stringify(data));
      return { ok: true, savedAt: data.savedAt };
    } catch {
      return { ok: false, reason: '当前浏览器未能保存工作稿。' };
    }
  }

  read(example) {
    try {
      const data = JSON.parse(this.#store.getItem(this.key(example.id)));
      if (!data) return { ok: false, reason: '还没有本机工作稿。' };
      if (!this.valid(data, example)) return { ok: false, reason: '工作稿结构与当前样稿不一致。' };
      const sections = example.sections.map((section) => {
        const draft = data.sections.find((candidate) => candidate.id === section.id);
        return { ...section, text: normalizeLineBreaks(draft.text), revision: draft.revision };
      });
      const result = {
        ok: true,
        active: data.active,
        savedAt: data.savedAt,
        manuscript: { ...example, sections },
        clips: [],
        approvals: [],
        range: null
      };
      if (data.schema >= 2) {
        result.clips = data.clips.map((clip) => ({ ...clip }));
        result.approvals = data.approvals.map((approval) => ({ ...approval }));
        result.range = data.range ? { ...data.range } : null;
      }
      return result;
    } catch {
      return { ok: false, reason: '当前浏览器未能读取工作稿。' };
    }
  }

  valid(data, example) {
    if (![1, 2].includes(data.schema) || data.id !== example.id || !Array.isArray(data.sections)) return false;
    if (data.sections.length !== example.sections.length) return false;
    if (!data.sections.every(validSection) || typeof data.savedAt !== 'string') return false;
    const identifiers = new Set(data.sections.map((row) => row.id));
    if (!identifiers.has(data.active) || !example.sections.every((row) => identifiers.has(row.id))) return false;
    if (data.schema < 2) return true;
    if (!Array.isArray(data.clips) || !data.clips.every(validClip)) return false;
    if (!Array.isArray(data.approvals) || !data.approvals.every(validApproval)) return false;
    if (data.range !== null && !validRange(data.range)) return false;
    const sectionIds = new Set(example.sections.map((row) => row.id));
    return data.clips.every((clip) => sectionIds.has(clip.section))
      && data.approvals.every((approval) => sectionIds.has(approval.section));
  }

}
