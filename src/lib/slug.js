// Georgian -> Latin (national system) so product URLs/slugs can be generated
// from Georgian names. Result always matches the database rule ^[a-z0-9]+(-[a-z0-9]+)*$
const MAP = {
  ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k',
  ლ: 'l', მ: 'm', ნ: 'n', ო: 'o', პ: 'p', ჟ: 'zh', რ: 'r', ს: 's', ტ: 't', უ: 'u',
  ფ: 'p', ქ: 'k', ღ: 'gh', ყ: 'q', შ: 'sh', ჩ: 'ch', ც: 'ts', ძ: 'dz', წ: 'ts',
  ჭ: 'ch', ხ: 'kh', ჯ: 'j', ჰ: 'h',
};

export function slugify(text) {
  const latin = [...String(text || '').toLowerCase()]
    .map((ch) => (Object.prototype.hasOwnProperty.call(MAP, ch) ? MAP[ch] : ch))
    .join('');
  return latin
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
