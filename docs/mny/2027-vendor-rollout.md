# 2027 vendor placement and outreach

This workflow covers numbered, nonfood booths for March 12–14 at Emma Prusch Park. Staff decide placements. The public map shows possible locations. Managing segment membership sends no messages.

## What to send first

1. **Reconcile before contacting vendors.** Match the application to the payment ledger and verify the final invoice, discounts, receipt date and amount received. Resolve duplicate applications and check the inbox for recent changes. A verified zero-dollar invoice with zero recorded payment counts as settled. An empty spreadsheet cell does not mean zero. Keep the dated workbook and review file private.
2. **Prioritize the two reminders.** Send **Booth payment reminder** to accepted vendors with a verified zero payment and **Invitation to apply** to eligible 2026 vendors without a 2027 application. Check the inbox for applications under a different name or address. Verify that the December 31, 2026 language is still current and that the public map and PDF work outside the dashboard. Keep partial balances out of both lists.
3. **Ask paid returners about their location.** Use **Returning vendor spot preference**. Verify the receipt date, payment, dimensions and previous labels. Record the reply (`KEEP MY LOCATION` or `CHOOSE DIFFERENT SPOT`) and date in the vendor’s staff notes. Check every returning neighbor before moving a boundary. A preference never reserves a location.
4. **Secure returning placements.** Compare 2026 labels with current inventory and check booth depth. Manually assign unchanged, compatible locations after acceptance, full payment and the vendor’s reply. Send the confirmation variant only after all numbers are saved. A different size, a shared spot or an occupied neighbor requires staff review. Contact affected vendors before choosing an alternative.
5. **Release remaining inventory in waves.** Verify the response cutoff and any exceptions with the supervisor. Finish manual assignments first. For each remaining paid vendor, verify that a compatible run still exists. Send private invitations in the agreed group order, as close together as practical within a group. Use the same-day plan only after the returning list is resolved. Record the recipients and send times. Check email history before retrying uncertain delivery. If no run fits, stop and offer a reviewed alternative before inviting that vendor.

## Reviewing the three letters

Open **Mexica New Year → Vendor Outreach** and select one of the three priority templates. Choose **Preview email** to see an example with the team signature. The default invitation includes only the application link and no attachments. It explains that remaining spots will be offered first come, first served after returning vendors receive priority. The payment reminder attaches the bilingual Vendor Guide and Booth Pricing PDFs and asks vendors to confirm their booth dimensions before paying. The returning vendor letter links to the map and attaches only the Vendor Guide. Check saved templates separately because they retain their own wording and files. Unsaved edits can be previewed. Saving changes the shared template and sends nothing.

Choose a **Segment** below **Fields**. Payment reminders start with **Accepted · unpaid**, invitations with **Invite to apply**, and returning spot requests with **Paid in full**. The picker remembers your choice per template in this browser tab. Choosing a custom list narrows the eligible group.

Use **… → New segment** to name a list and select vendors, **Edit segment** to change membership, or **View segments** to inspect lists and choose **Use segment**. Membership changes are shared with staff. Invitation lists contain eligible 2026 vendors and stay separate from 2027 applications. Use a unique name across both directories.

The sidebar shows total members. **Preview email** shows how many are eligible for the saved letter. Staff exclusions, duplicate records, conflicting historical numbers, incompatible booth sizes and existing invitations can remove candidates. Use **Preview for** to select one vendor. Check the links, recipient and details before using **Send to this vendor**. The server checks membership and eligibility again at delivery.

For a group, choose **Send** above **Fields**. Review the recipient list and select names to preview individual messages. Confirm only when everyone listed should receive the email. Choose **View sending progress** and keep the dashboard open. Reopen the batch to resume if interrupted. See [bulk operations](outreach-operations.md#approve-and-process-a-batch). Custom templates use the selection for test samples.

The returning vendor letter shows the vendor’s 2026 spot numbers in the subject and opening line. Both years use the same map. The map link for a returning vendor contains only numbered labels, for example `/vendor-map?spots=23,24`. The blue outline identifies last year’s location without changing current availability. Handle a missing or disputed location manually. A vendor who asks to move waits until all returning vendors have responded and staff have confirmed placements.

## Staff walkthrough

- **Mexica New Year → Vendor Outreach → Segments** opens `/mexica-new-year/outreach/segments`. Select a row to see its vendors. The three automatic segments show 2027 nonfood applicants and recalculate when opened. **Paid in full** and **Accepted · unpaid** reflect verified balances for accepted applications. Partial payments and missing amounts go to **Needs review**. Placement and identity warnings can overlap either payment group. Their creation date records when migration 0027 saved the segment definitions. Select one or more vendors and choose **Remove from segment**. The header checkbox selects the current page. Choose **Excluded** from the **All** dropdown to restore them.
- **New segment** creates a shared list of selected 2027 vendor records, including vendors outside the automatic groups. Historical applications are used only to check past locations and possible duplicates. Each application counts separately. Choose **Add vendors** from the **All** dropdown or select members and choose **Remove from segment**. These actions leave the vendor record and other lists unchanged.
- **Needs review** includes records with ambiguous identity, unknown category, unverified totals, partial payments, missing layout or incompatible placements. Payment and identity issues require staff review. Placement warnings can also appear for vendors in other segments. A previous assignment is matched by email, with name and duplicate checks. Check changed names and shared inboxes manually.
- **Applications → vendor → Payment** shows the recorded status. For an accepted vendor with a sent approval, use **Update payment** to record the agreed invoice subtotal and cumulative payment. Enter zero only after verifying no payment was received. Review the confirmation before saving. The form’s suggested price may differ from the final agreement.
- **Payment actions → Review payment email** opens the editable payment confirmation for accepted, fully paid 2027 nonfood applicants with no assigned spots. Staff can edit the default under **Vendor Outreach → Payment confirmation**. The message asks vendors to wait for a follow-up and sets the expectation of regular selection for payments after December 31, 2026. It contains no private link and sends only upon explicit staff action. The payment date and final placement process remain staff decisions.
- **More selection actions → Authorized spots** saves the paid frontage and depth. For manual placement, enter all adjacent numbers together, such as `23, 24`, and confirm **Assign spots**. Leaving the numbers blank saves only the layout. Assignment closes prior links without sending email. Refresh Segments and check the paid confirmation variant. Use **Send selection email** only for an approved wave. It remains a per-vendor action.
- **Spot Assignments** shows rear clearance on selected 2027 numbers. **Public map** opens `/vendor-map` or use `/vendor-map?lang=es`. Reload the page for current availability. White spots are available. A red outline rules out rear extensions. Faded spots are reserved, held or unavailable. The public page cannot reserve space. Existing claims remain private.
- **Booth pricing** is a [separate attachment](../../backend/app/modules/mny/vendor-pricing-2027.pdf). Run `uv run infra/guide/pricing.py` to regenerate it independently. The PDF and dashboard share the [2027 arts and crafts rates](../../frontend/src/modules/vendors/utils/boothPricing2027.json). Early pricing runs through December 31, 2026. January pricing runs through January 31, 2027. The last tier starts February 1. A 20 × 10 booth faces customers across 20 feet ($950 early). A 10 × 20 booth extends 20 feet back ($700 early). Confirm older requests with the vendor if orientation is unclear. A 15 × 10 booth requires staff review for placement.
- **Vendor guide** downloads [one English and one Spanish page](../../frontend/public/vendor-guide-2027.pdf). The [generator](../../infra/guide/build.py) uses a separate, pinned ReportLab dependency. It also writes a byte-identical attachment into the backend package. Saved template revisions keep their own attachments. From the project root run `uv run infra/guide/build.py` to regenerate after approved text changes. Outside macOS, set `ARIAL_FONT_DIR` to the folder containing `Arial.ttf`, `Arial Bold.ttf` and `Arial Italic.ttf`.

## Layout and payment rules

Frontage faces the public aisle. Each 10 feet of frontage consumes one numbered spot. Depth extends behind the booth. Every spot in a 20-foot-deep group must allow a rear extension.

| Frontage × depth | Numbered spots | Rear spaces |
| --- | ---: | ---: |
| 10 × 10 | 1 | 0 |
| 10 × 20 | 1 | 1 |
| 20 × 10 | 2 | 0 |
| 20 × 20 | 2 | 2 |
| 30 × 10 | 3 | 0 |
| 30 × 20 | 3 | 3 |

Front-only numbers are 12–22, 47–48, 96–101 and 114–173. A front-only number can still be free. Of 176 numbered locations, 79 are front-only and 97 allow rear space. This count does not account for neighboring claims, shared rear space or physical clearance on event day.

For the settled $950 purchase, the system requires 20 feet facing the aisle and 10 feet of depth. Keep the original application text. Verify mismatches before entering a payment. Other layouts require staff authorization. Partial, missing, waived, overpaid or contradictory totals need review. Only a positive, exactly settled invoice releases selection. Pricing and deadline priority remain staff decisions. The public guide explains the December 31, 2026 priority deadline. Verify the payment date separately.

## Release checklist

Review [B07 and B08](../BACKLOG.md#b07-vendor-decisions-and-spot-assignments) with the supervisor before going live. Verify Alembic revision 0029 on the reviewed target before switching application versions. Do not rerun an applied migration. Review existing authorizations without a depth and any outstanding invitations first. A verified 2027 layout is required to use a private link. Configure and test `BOOKING_PUBLIC_ORIGIN`, the PDF path and both language links on the chosen host. Verify anonymous access to the map and denial of anonymous staff requests. Confirm the [application](https://docs.google.com/forms/d/e/1FAIpQLSfMZNVW8MyMdqqMggFk1OZFKprxpzIj0EohiOcg4Rs7SZRiTQ/viewform) agrees with the approved prices and options before sharing. See the [booking runbook](vendor-spot-booking.md) for private-link security and delivery.
