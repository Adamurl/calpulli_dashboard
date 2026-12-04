import assert from "node:assert/strict";
import { test } from "node:test";
import { vendorBulkChanges } from "../src/modules/vendors/utils/vendorBulkChanges.ts";

const original = {
  id: "one",
  stage: "applied",
  category: "A&C",
  business_name: null,
  contact_name: null,
  follower_count: null,
  requested_spot_count: null,
};

test("bulk changes send only changed fields with original concurrency values", () => {
  assert.deepEqual(
    vendorBulkChanges([original], [{ ...original, stage: "hold" }]),
    [
      {
        id: "one",
        expected_stage: "applied",
        expected_category: "A&C",
        stage: "hold",
      },
    ],
  );
  assert.deepEqual(
    vendorBulkChanges([original], [{ ...original, stage: "accepted" }]),
    [
      {
        id: "one",
        expected_stage: "applied",
        expected_category: "A&C",
        stage: "accepted",
      },
    ],
  );
  assert.deepEqual(
    vendorBulkChanges([original], [{ ...original, category: null }]),
    [
      {
        id: "one",
        expected_stage: "applied",
        expected_category: "A&C",
        category: null,
      },
    ],
  );
});

test("reverting an edit removes the pending change even with a normalized category label", () => {
  assert.deepEqual(
    vendorBulkChanges([original], [{ ...original, category: "Arts & Crafts" }]),
    [],
  );
  assert.deepEqual(vendorBulkChanges([original], [original]), []);
});

test("bulk text and numeric edits carry the values originally loaded, including zero and null", () => {
  const changes = vendorBulkChanges(
    [original],
    [
      {
        ...original,
        business_name: " New name ",
        contact_name: "Contact",
        follower_count: 0,
        requested_spot_count: 2,
      },
    ],
  );
  assert.deepEqual(changes, [
    {
      id: "one",
      expected_stage: "applied",
      expected_category: "A&C",
      business_name: "New name",
      expected_business_name: null,
      contact_name: "Contact",
      expected_contact_name: null,
      follower_count: 0,
      expected_follower_count: null,
      requested_spot_count: 2,
      expected_requested_spot_count: null,
    },
  ]);
});
