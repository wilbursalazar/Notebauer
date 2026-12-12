const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/;
const LOCAL_SUFFIX = /\.(?:local|localhost|internal|home|lan|test|invalid|onion|example)$/;

export function addonNetworkHosts(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 16 || value.some(host => typeof host !== 'string')) {
    throw new Error('Network permissions need a list of at most 16 hostnames.');
  }
  const hosts = value.map(host => host.toLowerCase());
  if (hosts.some(host => !DOMAIN.test(host) || LOCAL_SUFFIX.test(host))) {
    throw new Error('Network permissions must name exact public hostnames.');
  }
  return [...new Set(hosts)];
}

export function addonNetworkURL(input: unknown, allowed: string[]): URL {
  if (typeof input !== 'string' || input.length > 8192 || !/^https:\/\//i.test(input) || /[\u0000-\u0020\u007f\\]/.test(input)) {
    throw new Error('Provide a public HTTPS URL of at most 8,192 characters.');
  }
  let url: URL;
  try { url = new URL(input); } catch { throw new Error('Provide a valid HTTPS URL.'); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !DOMAIN.test(url.hostname) || LOCAL_SUFFIX.test(url.hostname)) {
    throw new Error('Add-on requests require a public HTTPS hostname on the standard port and no URL credentials.');
  }
  if (!allowed.includes(url.hostname)) throw new Error('This hostname is not declared in the add-on’s network permissions.');
  url.hash = '';
  return url;
}

export interface AddonNetworkResponse {
  status: number;
  contentType: string;
  text: string;
}
