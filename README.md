# Blanket Run

A serverless winter relief dispatch board for coordinating blanket donations, volunteer pickup locks, shelter drop-offs, and audit trails.

## Live Demo
- App & API (AWS Lambda Function URL): https://fsliv3uhpkcoycmln6eohq3ru40xqjgh.lambda-url.ap-south-1.on.aws

## Architecture
- **Frontend (`index.html`):** Editorial dispatch board with urgency filtering, search, inline pickup locking modal, release/reassignment controls, audit trail viewer, and CSV export.
- **Backend (`index.mjs`):** Node.js AWS Lambda handler serving the UI on `GET /` and REST operations (`GET`, `POST`, `PATCH`) on `/api`.
- **Database (`blanketrun`):** Amazon DynamoDB table (`runId` partition key, on-demand capacity) storing blanket batches, status transitions, and append-only `history` logs.
- **Race-Condition Guard:** `PATCH /api` uses DynamoDB `ConditionExpression` checks to prevent double-claiming and returns `409 Conflict` on stale updates.

## Repository Files
- `index.mjs` — Lambda function handler and DynamoDB access logic
- `index.html` — Single-artifact frontend served by Lambda
- `README.md` — Project overview and architecture notes

## Limitations & Next Steps
- **Shelter demand board:** Currently captures `shelterTarget` per batch; a dedicated shelter-request queue and mid-route demand edits are planned next.
- **IAM hardening:** Execution role currently uses broad DynamoDB permissions for hackathon speed; tighten to least-privilege actions scoped to `blanketrun` post-event.
