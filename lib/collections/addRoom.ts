/** The ?add=1 link (the header's Add room): the dialog is opened once per visit of the link, when the session is known.
 * The page keeps its state while it is hidden (cacheComponents) and effects run again when it is shown, so "already
 * opened" is remembered until the address no longer asks for it. */
export function takeAddLink(taken: { current: boolean }, page: { asked: boolean; admin: boolean; signedIn: boolean | null }): boolean {
  if (!page.asked) {
    taken.current = false; // a later click on the link opens it again
    return false;
  }
  if (taken.current || !page.admin || page.signedIn === null) return false;
  taken.current = true;
  return true;
}
