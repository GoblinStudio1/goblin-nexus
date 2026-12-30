<div align="center">
  <img src="assets/logo.svg" alt="GOBLIN NEXUS" width="340">
  <h1>GOBLIN NEXUS</h1>
  <b>Connect. Automate. Evolve.</b>
  <p>WhatsApp Business assistant · Built by Goblin Studio</p>
</div>

## Overview

GOBLIN NEXUS is an original, modular Node.js command bot for the **official WhatsApp Business Cloud API**. Its default mode is an isolated browser command simulator; no number is connected, no outgoing WhatsApp message is possible, and no credentials are needed for local testing.

### Features in this MVP

- Bilingual command menu, help, connection check, about, service discovery, human support, privacy, and East Africa time.
- Official Meta webhook verification and HMAC signature validation on raw requests.
- Validated inbound text events for the configured business phone-number ID; no unsolicited messaging, group scraping, linked-device credentials or private media recovery.
- Server-side outbound replies to the exact inbound sender, with timeouts, bounded batches, transient hashed deduplication and per-sender rate controls.
- Optional external AI responses (explicit .ai confirm request, disabled by default; no conversation history or sender identity forwarded, reject obvious private data).
- Lightweight web sandbox, health check, zero runtime dependencies, automated CI.

## Run locally

Requires Node.js 22+ (Node 24 recommended).

```sh
npm ci
npm test
npm start
```

Open http://127.0.0.1:3000 and use the built-in local simulator. Its commands do not contact WhatsApp or AI. Create a local `.env` from `.env.example` for custom settings; it is ignored by Git.

Commands: `.menu`, `.help`, `.ping`, `.about`, `.services`, `.support`, `.privacy`, `.time`, `.ai`. A greeting such as "Habari" also opens the menu.

## Configure an authorized WhatsApp Business test number

Use Meta's [WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview) to create your own business app and use a designated **test number** first. Do not connect a personal account or import linked-device sessions.

1. Obtain the official test phone-number ID and scoped access token in Meta's developer dashboard. Generate a strong random webhook verify token and use the app secret from the same Meta app.
2. In the host's secure environment settings set `NEXUS_MODE=live`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, and `WHATSAPP_GRAPH_VERSION` (a version officially supported by your app). Never paste secrets into the repository, logs or client code.
3. Configure an HTTPS webhook callback at `https://YOUR-HOST/webhook`, supply your verify token, and subscribe to the messages field. Our GET handler returns Meta's challenge only for the matching token; POST requests require a valid signature.
4. Use an authorized test recipient to send ".menu" to the test number. Check Meta message delivery status. This repository's automated tests use injected mock providers and do not demonstrate live WhatsApp delivery.

Optional: set `NEXUS_SUPPORT_URL` to your real HTTPS support page. It is shared only in response to an explicit support request.

### Optional AI

AI is disabled by default (including in all demo modes). An operator can enable it by setting `NEXUS_AI_ENABLED=1`, `OPENAI_API_KEY`, and `OPENAI_MODEL` to a supported model. Only a user who explicitly types `.ai confirm [general question]` after being informed that the text goes to an external provider gets this feature; never input sensitive information. Obvious sensitive patterns are blocked, not a comprehensive detection guarantee. AI output is clearly labeled and should not be treated as confirmed business advice, pricing or commitments.

## Deployment

A Render Blueprint for an isolated demo is included. Host a Node service with `npm ci`, `npm start`, Node 24 and health path `/api/health`. Provide real credentials in the host's secret manager only when ready to activate the test number. No production deployment or real provider connection is included by default.

## Architecture and operational limits

```text
Authorized WhatsApp message → Meta webhook → HMAC verification → event filter
                            → command router → official Graph API reply

Local demo → simulator endpoint → command router → isolated response
```

The prototype acknowledges authenticated webhook batches quickly and processes up to four replies concurrently from a bounded in-memory queue of 100. Deduplication and rate buckets are short-lived in-memory state, not durable across restart or across workers. Messages are not stored by the application, and logs contain aggregate failure counters only. A crash during processing can lose a reply; uncertain sends are not automatically retried. For production, replace the memory controller and background dispatcher with a durable transactional queue, coordinated rate limits, service-level monitoring, and authenticated operator tools. A provider response is not proof that a recipient has received or read a message. Public use of real data requires a reviewed privacy notice, retention policy and appropriate authorization; do not enable bulk or unsolicited messaging.

## Verification

```sh
npm run check
npm test
```

Tests cover mode validation, command routing, AI confirmation, signed webhook verification, event filtering, duplicate suppression, rate limits, provider errors, and the local demo HTTP entry point.

**GOBLIN NEXUS · Built by Goblin Studio**
