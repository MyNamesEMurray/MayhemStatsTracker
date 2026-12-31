import assert from "node:assert/strict";
import { it } from "node:test";
import { MAX_PATCHES, MIN_PATCHES, patchWindow } from "../website/src/lib/patchWindow.ts";

const patches = Array.from({ length: 30 }, (_, i) => `26.${30 - i}`);

it("stops at the minimum when that is plenty", () => {
  assert.deepEqual(
    patchWindow(patches, () => 50_000),
    patches.slice(0, MIN_PATCHES),
  );
});

it("reaches further back when recent patches are thin", () => {
  assert.equal(patchWindow(patches, () => 12_500).length, 8);
});

it("never grows past the limit, and takes what there is", () => {
  assert.equal(patchWindow(patches, () => 10).length, MAX_PATCHES);
  assert.equal(patchWindow(["26.1"], () => 10).length, 1);
  assert.deepEqual(
    patchWindow([], () => 0),
    [],
  );
});
