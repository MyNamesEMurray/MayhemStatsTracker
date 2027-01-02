import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseOfferedAugments } from "../src/shared/offered-augments.ts";

describe("parseOfferedAugments", () => {
  const offer = {
    augment_1: { name: "Recursion" },
    augment_2: { name: "BONK!" },
    augment_3: { name: "Terror" },
  };

  it("reads the three slots in card order", () => {
    assert.deepEqual(parseOfferedAugments(offer), ["Recursion", "BONK!", "Terror"]);
    assert.deepEqual(
      parseOfferedAugments({
        augment_3: { name: "c" },
        augment_1: { name: "a" },
        augment_2: { name: "b" },
      }),
      ["a", "b", "c"],
    );
  });

  it("accepts the same object serialized to a string", () => {
    assert.deepEqual(parseOfferedAugments(JSON.stringify(offer)), ["Recursion", "BONK!", "Terror"]);
  });

  it("drops empty slots, which is what an offer that has closed looks like", () => {
    assert.deepEqual(
      parseOfferedAugments({ augment_1: { name: "" }, augment_2: { name: "  " }, augment_3: {} }),
      [],
    );
    assert.deepEqual(
      parseOfferedAugments({ augment_1: { name: "Terror" }, augment_2: { name: "" } }),
      ["Terror"],
    );
  });

  it("returns nothing for anything that is not an offer", () => {
    for (const bad of [null, undefined, 3, "not json", "[]", { slot_1: { name: "x" } }, []]) {
      assert.deepEqual(parseOfferedAugments(bad), []);
    }
  });
});
