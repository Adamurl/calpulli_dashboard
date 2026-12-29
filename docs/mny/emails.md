# Mexica New Year emails

Open **Mexica New Year → Emails** to find sent messages recorded by the dashboard. Search by vendor business name, recipient address or subject. Open a row to review the saved message. A sent record means the provider accepted the message. It does not establish inbox delivery.

The history includes successful sends with saved text. It excludes archived events, failed or uncertain attempts and the test workspace. Outreach uses the campaign year even when the invited vendor last participated in a different year. Other messages use the application year. Categories come from the send action. An individual message with no specific workflow purpose appears under Other.

The dashboard uses stored previews and attachment names. It does not query Gmail. Manual BCC sends and incoming replies are outside this view until [B03](../BACKLOG.md#b03-mailbox-ingestion-and-follow-ups) is implemented.

## Staff API

`GET /api/v1/mny/emails` requires a verified staff session. The page returns `items`, `total`, `limit` and `offset`, sorted by send time descending with the event ID as the tie breaker. Each item carries the event ID, vendor ID and name, event year, timestamp, category and stored message details.

| Optional parameter | Behavior |
| --- | --- |
| `q` | Literal case-insensitive substring, up to 200 characters |
| `category` | `application`, `outreach`, `spot_selection`, `spot_confirmation` or `other` |
| `event_year` | One season, defaults to all eligible seasons |
| `limit` | 1 to 100, defaults to 25 |
| `offset` | 0 to 100000, defaults to 0 |
