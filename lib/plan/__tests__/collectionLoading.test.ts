import test from "node:test";
import assert from "node:assert/strict";
import { takeAddLink } from "../../collections/addRoom";
import { forgetRequests, keepVersion, shareRequest } from "../../sharedRequest";

test("?add=1 opens the dialog once, however often the page's effects run again", () => {
  const taken = { current: false };
  const link = { asked: true, admin: true, signedIn: true };
  assert.equal(takeAddLink(taken, { ...link, signedIn: null }), false); // not known yet: not used up either
  assert.equal(takeAddLink(taken, { ...link, admin: false }), false);
  assert.equal(takeAddLink(taken, link), true);
  assert.equal(takeAddLink(taken, link), false); // Strict Mode, or back to the page
  assert.equal(takeAddLink(taken, { ...link, asked: false }), false);
  assert.equal(takeAddLink(taken, link), true); // the link clicked again
});

test("the same request in flight is sent once; afterwards it is sent again", async () => {
  let sent = 0;
  const load = async () => ++sent;
  assert.deepEqual(await Promise.all([shareRequest("a", load), shareRequest("a", load), shareRequest("b", load)]), [1, 1, 2]);
  assert.equal(await shareRequest("a", load), 3);
});

test("after a change nobody joins a request sent before it, and the old one ending does not drop the new", async () => {
  const ends: ((v: string) => void)[] = [];
  const load = () => new Promise<string>((resolve) => ends.push(resolve));
  const before = shareRequest("c", load);
  forgetRequests();
  const after = shareRequest("c", load);
  ends[0]("old");
  assert.equal(await before, "old");
  const joined = shareRequest("c", load);
  assert.equal(ends.length, 2);
  ends[1]("new");
  assert.deepEqual(await Promise.all([after, joined]), ["new", "new"]);
});

test("a failed request is not remembered", async () => {
  await assert.rejects(shareRequest("d", () => Promise.reject(new Error("down"))), /down/);
  assert.equal(await shareRequest("d", async () => "up"), "up");
});

test("a room read again keeps the version on screen unless a newer one was saved", () => {
  const shown = { name: "a", version: { id: "v1" } };
  assert.equal(keepVersion(shown, { name: "b", version: { id: "v1" } }).version, shown.version);
  assert.equal(keepVersion(shown, { name: "b", version: { id: "v1" } }).name, "b");
  assert.equal(keepVersion(shown, { name: "b", version: { id: "v2" } }).version.id, "v2");
});
