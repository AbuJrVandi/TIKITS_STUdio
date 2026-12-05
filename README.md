# TIKITS Print Studio

A local desktop-first tool for transferring the original QR code, four-digit sales code and ticket reference from a TIKITS physical-ticket PDF onto custom ticket artwork. It prints PDFs only; it does not activate, sell or redeem tickets.

## Requirements

- Node.js 24 LTS and npm.
- Windows, macOS or Linux.

## Install and run

```sh
npm install
npm run dev
```

Open the local address printed by Vite, normally `http://127.0.0.1:5173`. The API binds only to `127.0.0.1`. `npm run start` serves the production build at `http://127.0.0.1:4317` after `npm run build`.

The development command compiles the worker to JavaScript before starting the local API and Vite. This keeps PDF processing isolated from the frontend development runtime.

## Use the studio

1. Upload the original TIKITS physical-ticket PDF. The extraction limit defaults to 40 MB, 500 pages and 2,000 tickets. The source must contain selectable ticket text, a `TIKITS` header, a `TICKET NUMBER` label, a `SCAN AT EVENT ENTRY` label, and a `SALES CODE` label for each ticket. Each ticket's code is associated by its position below that label. The QR scan label anchors a high-resolution render crop; ZXing checks the data before the image is placed.
2. Upload your PNG or JPEG artwork, or use the supplied THE INVASION design. Artwork bytes remain unchanged in the output. Check the artwork dimensions and effective print resolution shown in the panel.
3. Use the default placement, or unlock the editor and move/resize its QR and code boxes. QR boxes stay square; the PDF generator checks that the code and quiet zone fit.
4. Navigate tickets, inspect the records table, and make a single-ticket or current-sheet demonstration proof. Those previews are watermarked; each QR placement is decoded again from the rendered PDF.
5. Review the source event against the artwork. Production export stays disabled for unresolved tickets, duplicate identities, unreviewed artwork or mismatched event details. The supplied THE INVASION image has dates that conflict between the main and detachable sections; its original bytes are preserved and the supplied design is limited to demonstration proofs. Use corrected artwork for production.
6. Select two tickets per A4 landscape sheet, three per A4 portrait sheet, or four per A3 portrait sheet. Create a complete PDF for every validated ticket; both source QR codes are decoded again from the output. Resolve artwork and event review warnings before production printing. Print at actual size (100%). A batch manifest can be downloaded separately and contains sensitive ticket numbers, sales codes and batch references.

Review any ticket flagged by extraction in the records tab. Correct a ticket number, sales code or batch reference only after comparing it with the linked page in the original PDF. QR payloads cannot be edited. Unresolved QR data blocks preview and production output.

## Commands

```sh
npm run dev          # Vite client and local Express API
npm run build        # Type checks and production build
npm run start        # Serve the production build on localhost
npm run typecheck    # Strict client and server TypeScript checks
npm run lint         # ESLint
npm run test         # Unit and PDF integration tests using synthetic tickets
npm run test:e2e     # Playwright UI workflow tests
npm run test:bulk    # Synthetic 1,000-ticket extraction and print stress test
```

Playwright uses its managed Chromium build by default. Install it once with `npx playwright install chromium`, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to an installed Chrome executable.

To run the optional private-PDF regression test, set `TIKITS_REFERENCE_PDF` to a local path to the reference PDF and run `npm test`. Its outputs are under the ignored `tests/private` folder. Never add real ticket PDFs, payloads, manifests or generated proof PDFs to Git.

## Configuration

Copy `.env.example` to `.env` to change local resource limits:

| Variable | Default | Meaning |
|---|---:|---|
| `PORT` | `4317` | Local API and production server port |
| `MAX_UPLOAD_MB` | `40` | Maximum PDF or artwork upload size |
| `MAX_PAGES` | `500` | Maximum source pages |
| `MAX_TICKETS` | `2000` | Maximum detected tickets |
| `MAX_PIXELS` | `24000000` | Maximum decoded pixels per image or PDF page |
| `JOB_TIMEOUT_MS` | `900000` | Maximum time for one extraction or render job |
| `JOB_TTL_MS` | `3600000` | Inactivity period before local job files are removed |
| `DATA_DIR` | `.data` | Private local temporary job storage |

PDF.js opens documents with scripting disabled by default, no external URL loading and a bounded worker process. Upload signatures, page counts, image format, decoded image size, request bodies, job ownership and processing time are checked. The app makes no requests to QR payload URLs. Do not expose the development or production server to a network; it has no account system for public hosting.

## Layout and implementation notes

PDFKit embeds the original artwork once per PDF and places each source QR image twice. Sales codes remain selectable PDF text. A4 portrait fits three 190 mm tickets per sheet; A4 landscape fits two 260 mm tickets per sheet; A3 portrait fits four 260 mm tickets per sheet. Incomplete sheets contain no blank tickets. Page previews and downloadable output share the same PDF rendering code.

The initial extraction profile targets the labelled TIKITS physical-ticket layout in the supplied reference. Scanned PDFs without text, changed layouts, encrypted PDFs and tickets without the expected labels require review or are not supported. QR regions that cannot be confidently located or decoded are flagged. Production output requires every ticket to have a unique readable QR and a confirmed four-digit code.

Dependencies are installed from npm and reviewed by npm's advisory audit during installation. This is a point-in-time result, not a guarantee that packages have no vulnerabilities; run `npm audit` when updating dependencies.

## Render deployment

Use build command `npm ci && npm run build` and start command `npm run start`. On Render the server binds to `0.0.0.0` and uses the supplied `PORT`. API access accepts the Render external URL automatically; set `PUBLIC_URL` for a custom domain. Use `/api/health` as the health check path. Uploaded tickets are processed on the hosted server and temporary jobs expire or are lost on restart.
