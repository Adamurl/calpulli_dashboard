import assert from "node:assert/strict";
import { test } from "node:test";
import {
  vendorAddressLines,
  vendorTypeLabel,
  vendorTypeOptions,
} from "../src/modules/vendors/utils/vendorDisplay.ts";

test("vendor types use consistent names and do not repeat aliases", () => {
  assert.deepEqual(
    vendorTypeOptions([
      "FOOD",
      "food",
      " Food ",
      "A&C",
      "arts_crafts",
      "Arts & Crafts",
      "arts and crafts",
      "DANZANTES",
      "danzante",
      "non-profit",
      "NON_PROFIT",
      "Craft",
      "CRAFT",
      null,
      " ",
    ]),
    ["Arts & Crafts", "Danzante", "Food", "Non-Profit"],
  );
  assert.equal(vendorTypeLabel("  small_business  "), "Small Business");
  assert.equal(vendorTypeLabel(null), null);
});

test("Hold is an application status and removed categories are never selectable", () => {
  assert.equal(vendorTypeLabel("Food Hold"), "Food");
  assert.equal(vendorTypeLabel("HOLD"), null);
  assert.deepEqual(
    vendorTypeOptions(["Food Hold", "HOLD", "OTHER", "SMALL", "A&C"]),
    ["Arts & Crafts", "Food"],
  );
});

test("address formatting keeps apartment lines and combines city, state and ZIP", () => {
  assert.deepEqual(
    vendorAddressLines("123 Example St, Suite 2, San Jose, ca 95112"),
    ["123 Example St", "Suite 2", "San Jose, CA 95112"],
  );
  assert.deepEqual(
    vendorAddressLines("123 Example St\r\nSan Jose, CA 95112-1234"),
    ["123 Example St", "San Jose, CA 95112-1234"],
  );
  assert.deepEqual(vendorAddressLines("Address without clear separators"), [
    "Address without clear separators",
  ]);
  assert.deepEqual(
    vendorAddressLines("10 Example Road, London, SW1A 1AA, UK"),
    ["10 Example Road", "London", "SW1A 1AA", "UK"],
  );
  assert.deepEqual(vendorAddressLines(null), []);
});
