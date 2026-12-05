import assert from "node:assert/strict";
import test from "node:test";
import {BEST_MAX, bestHtml, pageHtml, recapPhotos, recapSlides, suggestBest, toggleBest, validBest} from "../scripts/rules.mjs";

const photo = (id, kind, time) => ({id, kind, time, src: `${id}.webp`, caption: ""});
const night = [
  photo("a", "manual", 1), photo("b", "crit", 2), photo("c", "fumble", 3), photo("d", "boss", 4), photo("e", "levelUp", 5),
  photo("f", "crit", 6), photo("g", "victory", 7), photo("h", "dawn", 8)
];

test("the suggestion takes crits, then bosses, then level ups, then the newest", () => {
  assert.deepEqual(suggestBest(night, 5), ["b", "d", "e", "f", "h"]);
  assert.deepEqual(suggestBest(night, 3), ["b", "d", "f"].sort());
});

test("the suggestion comes back in the order the photos were taken", () => {
  const ids = suggestBest(night);
  assert.deepEqual(ids, night.filter(p => ids.includes(p.id)).map(p => p.id));
});

test("with only crits, the newest crits win", () => {
  const crits = [1, 2, 3, 4, 5, 6, 7].map(n => photo(`c${n}`, "crit", n));
  assert.deepEqual(suggestBest(crits), ["c3", "c4", "c5", "c6", "c7"]);
});

test("a short session is suggested whole, an empty one gives nothing", () => {
  assert.deepEqual(suggestBest(night.slice(0, 2)), ["a", "b"]);
  assert.deepEqual(suggestBest([]), []);
  assert.deepEqual(suggestBest(undefined), []);
  assert.equal(BEST_MAX, 5);
});

test("without timestamps the later photo counts as newer", () => {
  const plain = ["x", "y", "z"].map(id => ({id, kind: "manual"}));
  assert.deepEqual(suggestBest(plain, 2), ["y", "z"]);
});

test("toggling adds up to the limit and removes again", () => {
  let selected = [];
  for ( const id of ["a", "b", "c", "d", "e"] ) selected = toggleBest(selected, id);
  assert.equal(selected.length, 5);
  assert.equal(toggleBest(selected, "f"), selected);
  assert.deepEqual(toggleBest(selected, "c"), ["a", "b", "d", "e"]);
  assert.deepEqual(toggleBest(["a"], "b", 1), ["a"]);
});

test("a stored choice keeps only photos that still exist, in photo order, within the limit", () => {
  assert.deepEqual(validBest(night, ["h", "zz", "b"]), ["b", "h"]);
  assert.deepEqual(validBest(night, undefined), []);
  assert.deepEqual(validBest(night, night.map(p => p.id)).length, 5);
});

test("a recap with a choice shows only those photos, otherwise all", () => {
  assert.deepEqual(recapPhotos(night, ["d", "b"]).map(p => p.id), ["b", "d"]);
  assert.equal(recapPhotos(night, []).length, night.length);
  assert.equal(recapPhotos(night, undefined).length, night.length);
  assert.deepEqual(recapSlides(recapPhotos(night, ["e"])), ["intro", "e"]);
});

test("the page section lists the chosen photos and nothing without a choice", () => {
  assert.equal(bestHtml([], "Best"), "");
  const html = bestHtml([{...night[1], caption: "Big <hit>"}], "The best");
  assert.match(html, /<section class="sca-best"><h2>The best<\/h2>/);
  assert.match(html, /data-photo-id="b"/);
  assert.ok(html.includes("Big &lt;hit&gt;"));
});

test("the page puts the best section before the photos", () => {
  const html = pageHtml(night.slice(0, 2), {intro: "i", meta: () => "m", empty: "e", best: bestHtml([night[1]], "Best")});
  assert.ok(html.indexOf("sca-best") < html.indexOf("sca-page"));
  assert.ok(!pageHtml(night.slice(0, 2), {intro: "i", meta: () => "m", empty: "e"}).includes("sca-best"));
});
