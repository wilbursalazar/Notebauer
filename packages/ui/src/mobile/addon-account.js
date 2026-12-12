export const accountHosts = {
  readwise: 'readwise.io',
  instapaper: 'www.instapaper.com',
  'notion-excel': 'api.notion.com',
};

export function accountRequest(addon, url) {
  const id = addon.id;
  const credential = addon.permissions?.credential;
  if (id === 'readwise' && credential === 'readwise' && /^https:\/\/readwise\.io\/api\/v2\/export\/(?:\?pageCursor=[^&#]+)?$/.test(url)) {
    return { id, query: new URL(url).searchParams.get('pageCursor') ?? '', detail: 'Readwise will receive your private highlights and notes.' };
  }
  if (id === 'instapaper' && credential === 'instapaper') {
    const match = /^https:\/\/www\.instapaper\.com\/api\/2\/bookmarks\?(since=[1-9]\d{0,10}&limit=25&offset=\d{1,10})$/.exec(url);
    if (match) return { id, query: match[1], detail: 'Instapaper will receive up to 25 private bookmark changes.' };
  }
  if (id === 'notion-excel' && credential === 'notion') {
    const match = /^https:\/\/api\.notion\.com\/v1\/pages\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\/markdown$/.exec(url);
    if (match) return { id, query: match[1], detail: 'Notion / Excel will receive page ' + match[1] + ' as Markdown.' };
  }
  throw new Error('This account request is not permitted.');
}

export async function requestAccount(addon, url, signal, approve, send) {
  const { id, query, detail } = accountRequest(addon, url);
  if (signal.aborted || !await approve(detail) || signal.aborted) throw new Error('Account access declined.');
  const result = await send(id, query);
  if (signal.aborted) throw new Error('The command has ended.');
  return result;
}
