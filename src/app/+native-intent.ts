import { isOAuthRedirect } from '@/auth/oauth';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  // The sign-in in progress receives the OAuth redirect. It mustn't also be opened as a screen.
  return isOAuthRedirect(path) ? null : withoutRepeats(path);
}

/** A repeated parameter reaches a screen as a list, where all of them expect text. Any web page can link here. */
function withoutRepeats(link: string): string {
  const [address, fragment] = link.split('#', 2);
  const start = address.indexOf('?');
  if (start < 0) return link;
  const given = new URLSearchParams(address.slice(start + 1));
  const kept = new URLSearchParams();
  let repeated = false;
  given.forEach((value, name) => {
    if (kept.has(name)) repeated = true;
    else kept.append(name, value);
  });
  return repeated ? `${address.slice(0, start)}?${kept}${fragment ? `#${fragment}` : ''}` : link;
}
