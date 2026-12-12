const searches = {
  wikipedia: 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrnamespace=0&gsrlimit=10&prop=extracts&exintro=1&explaintext=1&exchars=1200&exlimit=10&gsrsearch=',
  'open-library': 'https://openlibrary.org/search.json?limit=10&fields=key,title,author_name,first_publish_year&q=',
};

export const searchHosts = Object.fromEntries(Object.entries(searches).map(([id, prefix]) => [id, new URL(prefix).hostname]));

export function searchRequest(id, url) {
  const prefix = Object.hasOwn(searches, id) && searches[id];
  if (!prefix || !url.startsWith(prefix)) throw new Error('Only Wikipedia and Open Library searches are available on this device.');
  const encoded = url.slice(prefix.length);
  const query = decodeURIComponent(encoded);
  if (!query.trim() || query.length > 300 || /[\p{Cc}\p{Bidi_Control}]/u.test(query) ||
      encodeURIComponent(query).replaceAll("'", '%27') !== encoded) throw new Error('Invalid search query.');
  return { id, query };
}
