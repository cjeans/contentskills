/**
 * On a person's own computer there are no accounts, so the address a request names is part of what keeps the
 * service theirs. A page on any website can point a name of its own at 127.0.0.1 (DNS rebinding) and the browser
 * then treats this service as part of that site: the page could read every answer. The browser still sends the name
 * it used in `Host`, so a request that names anything but this computer is refused.
 *
 * When the person serves it to their own network (PUBLIC_HOST, docs/LAN.md), the one name they chose for this
 * computer there is theirs too, and is passed in as `names`.
 */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;
const PORT = /^:\d{1,5}$/;

/** True when a `Host` header names this computer: by its loopback names, or by one of `names` (bare host names). */
export function isLocalHost(host: string | null | undefined, names: readonly string[] = []): boolean {
  if (typeof host !== 'string') return false;
  if (LOCAL_HOST.test(host)) return true;
  const lower = host.toLowerCase();
  return names.some((name) => {
    const wanted = name.toLowerCase();
    if (wanted === '' || !lower.startsWith(wanted)) return false;
    const rest = lower.slice(wanted.length);
    return rest === '' || PORT.test(rest);
  });
}

/**
 * True when a request has no `Origin` (it is not from a web page: an agent, a command) or its `Origin` is a page
 * served from this computer, by a loopback name or one of `names`. A page elsewhere, and a sandboxed frame (`null`), are not.
 */
export function isLocalOrigin(origin: string | null | undefined, names: readonly string[] = []): boolean {
  if (origin === undefined || origin === null || origin === '') return true;
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && isLocalHost(url.host, names);
  } catch {
    return false;
  }
}
