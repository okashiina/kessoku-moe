// VTTCue.text keeps the raw markup (and some feeds carry escaped tags or ASS
// overrides); our caption is painted as a plain string, so clean it first.
const ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&lrm;': '\u200e',
  '&rlm;': '\u200f',
};

export function cleanCueText(raw: string): string {
  return (
    raw
      // &amp; goes last so it can't form a second round of entities.
      .replace(/&(?:lt|gt|quot|#39|apos|nbsp|lrm|rlm);/g, (e) => ENTITIES[e])
      .replace(/&amp;/g, '&')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .replace(/<(?:\d+:)?\d{2}:\d{2}\.\d{3}>/g, '')
      .replace(/\{\\[^}]*\}/g, '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n')
  );
}
