# Integration contracts and setup

Detailed wire contracts are in the [Wix webhook reference](presentations/wix-webhook.md), [Gmail provider reference](email/gmail-provider.md), and [Outlook mailbox reference](email/outlook.md). Application-level email endpoints are documented in the [email workflow API](email/api.md).

## Current state

The Wix Contact Us receiver and its Inbox section are implemented locally. The Contact Us automation still needs a review of its Wix request preview and a live delivery test. See the [presentation webhook reference](presentations/wix-webhook.md) for the presentation receiver. The Gmail sending adapter and environment-based refresh-token support are implemented locally. See [Email workflow](email/README.md).

## Wix Contact Us automation

1. Apply Alembic revision `0012` to the reviewed dashboard database. Vercel does not run Alembic migrations. Use the existing [Supabase migration procedure](presentations/operations-import.md#local-configuration-and-target).
2. In the Vercel dashboard project, open **Settings → Environment Variables**. Add `WIX_CONTACT_FORM_ID` with the Contact Us form ID and `WIX_CONTACT_WEBHOOK_TOKEN` with a new secret generated with `openssl rand -hex 32`. Set both on the **Production** environment and deploy the updated code. The existing Vercel rewrite serves this endpoint. [Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)
3. In Wix Automations, create a **Form submitted** trigger scoped to **Contact Us**. Add **Send HTTP request** and set the method to **POST**. Use the production dashboard URL followed by `/api/v1/integrations/wix/contact`.
4. Enable **Nest request body under data** and select **Choose fields**. Add the mappings below. [Wix HTTP request setup](https://support.wix.com/en/article/the-new-automation-builder-sending-data-via-webhook)
5. Preview the request with fictional answers. Confirm that `form_id` matches the Vercel setting and `submission_id` identifies the individual submission. Test delivery and look for the message under **Inbox → Website contact messages** before enabling the automation for real submissions.

| Key | Wix value |
| --- | --- |
| `webhook_token` | Static value matching `WIX_CONTACT_WEBHOOK_TOKEN` |
| `form_id` | Form ID from the trigger, or the exact Contact Us form ID as a static value |
| `submission_id` | Submission ID from the trigger |
| `first_name` | First Name |
| `last_name` | Last Name |
| `email` | Email |
| `phone` | Phone, as text with country code when supplied |
| `message` | Message, required |

Names, email, and phone may be blank, null, or omitted. If Wix supplies an email, it must be valid.

The receiver returns **201** for a saved submission and **200** for an identical retry. Reusing a submission ID for different answers returns **409**. The Inbox lists the latest submissions first for approved staff. The contact receiver stores the submission only. Existing Outlook and presentation workflows use their own routes.

## Wix presentation automation target

The intended flow is Wix Forms, then **Send HTTP request**, then FastAPI, then PostgreSQL. The target is the hosted backend route:

```text
https://<your-api-host>/api/v1/integrations/wix/presentations
```

This is a deployment placeholder, not a live URL. Do not send the form to a Supabase REST table or include database credentials in Wix.

[Wix's HTTP request documentation](https://support.wix.com/en/article/the-new-automation-builder-sending-data-via-webhook) describes **Choose fields**, custom key mapping, body nesting, and **Preview request body**. The current adapter accepts the explicit contract below. It does not guess the format of **All automation data**.

## Configure the request after preview review

1. Set the method to **POST**.
2. Choose **Choose fields** and map exact API key names to form values.
3. Enable **Nest request body under data**.
4. Add the stable provider `submission_id` and the form's `form_id`.
5. Add `webhook_token` as a private static value matching `WIX_WEBHOOK_TOKEN`. Do not map it from a requester-editable form field.
6. Map the required and optional presentation fields in [the data reference](presentations/README.md).
7. Preview a fictional test submission and confirm its actual JSON before activating the automation.

The backend also requires `WIX_FORM_ID`. It rejects a different form with HTTP 403. The form ID is an identifier, not a secret. Keep `WIX_WEBHOOK_TOKEN` independent from email capability secrets and user access tokens.

The body has a flat field map inside `data`. This fictional example deliberately leaves the credential blank and cannot authenticate:

```json
{
  "data": {
    "webhook_token": "",
    "form_id": "fictional-form",
    "submission_id": "fictional-submission",
    "event_date": "2027-03-20",
    "start_time": "14:00",
    "end_time": "15:00",
    "event_timezone": "America/Los_Angeles",
    "event_types": ["cultural_organization"],
    "event_purpose": "Fictional cultural education event",
    "venue_address": "Fictional venue, San Jose, CA",
    "estimated_guests": 100,
    "required_logistics": ["1 Microphone & Stand", "1 Small Table"],
    "contact_first_name": "Sample",
    "contact_last_name": "Coordinator",
    "contact_email": "sample@example.org",
    "contact_phone": "+1 555 010 0200"
  }
}
```

Dates use ISO format. Times use local values with a separate timezone field. `estimated_guests` must be a JSON integer. Checkbox values must be JSON arrays. See the [Wix choice labels](presentations/wix-webhook.md#wix-choice-labels) for accepted display labels and codes.

In **Send HTTP request** → **Choose fields**, add the key `required_logistics` and select the **Required Logistics** checkbox group as its value. Remove the `audience_distance_12ft` and `unavailable_logistics` mappings. In **Preview request body**, check both a submission with selections and one with zero selections, which should send `"required_logistics": []`. Apply Alembic revision `0011` and deploy the compatible backend before switching the live mapping.

In the Wix **Send an email** action, replace both old logistics lines with **Required logistics you indicated you cannot accommodate** and insert the **Required Logistics** form value using the property picker. For email templates managed in Calpulli, use the [Required Logistics placeholder](email/templates.md#variable-contract).

## Persistence and recovery

A first accepted submission returns HTTP 201 with its internal UUID and `status=created`. A retry with the same form ID, submission ID, and normalized content returns HTTP 200 with `status=duplicate`. Changed content under the same identity returns HTTP 409. The receiver acknowledges after the request and its activity commit.

The body limit is 64 KiB. Errors never echo the credential or requester details. The source snapshot excludes `webhook_token`. Keep an operational record of failed deliveries without copying personal data into general logs.

End-to-end delivery, Wix retry timing, rate controls, alerting, and reconciliation remain deployment acceptance checks. There is no Wix recovery queue. The separate MNY outreach worker does not process failed Wix deliveries.

## Google Workspace and Gmail

The local sending adapter supports OAuth refresh, `gmail.send`, MIME delivery, provider message/thread IDs, and outbound replies that retain conversation headers. Application drafts and approvals are implemented. Default delivery is mocked. See the [Gmail technical reference](email/gmail-provider.md) for exact inputs, outputs, and error handling.

An approved organizational mailbox and initial OAuth consent setup are still required for live activation. Incoming reply ingestion, Pub/Sub notifications, and background synchronization are tracked in [B03](BACKLOG.md#b03-mailbox-ingestion-and-follow-ups).

Future synchronization must persist progress and process messages idempotently. Notifications indicate a mailbox change; they are not the message-history source. Reconcile periodically, retry transient failures with bounded backoff, and define full resynchronization when incremental history expires.

Encrypt refresh tokens with separately managed keys. Restrict token access and define revocation, rotation, and reconnect procedures. Never log authorization codes, tokens, or email contents.

## Hosting decision

The receiver needs a reachable HTTPS backend before Wix can call it. [Vercel supports FastAPI](https://vercel.com/docs/frameworks/backend/fastapi), but a deployment still needs a plan review, database connection choice, dependency lockfile, secret setup, and request-limit checks. Do not assume a free plan is suitable for the organization's use.

Hosting is a later, separately authorized step. The current Docker and engine configuration is not claimed to be configured for a serverless transaction pooler. Verify prepared-statement support, connection options, and connection limits for the chosen Supabase endpoint before deployment.

Future integration and hosting work is consolidated in [the backlog](BACKLOG.md). Configuration procedures above document target operations and do not authorize running them.
