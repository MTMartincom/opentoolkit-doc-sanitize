# MIA · OpenToolkit — DOC-SANITIZE

**100% Local, Privacy-First PDF & Image Redactor and Metadata Wiper in the Browser.**

**DOC-SANITIZE** is the second utility in **MIA · OpenToolkit**, a suite of zero-dependency, browser-native tools crafted by **MTMartin** — free to use for everyone, source-available for inspection. Unlike superficial PDF editors that only place a black box over selectable text, DOC-SANITIZE **rasterizes pages, burns redactions or pixelation blur directly into the pixel buffer, and rebuilds a clean file from scratch**—permanently destroying underlying text layers and embedded EXIF/GPS/XMP metadata.

**Live App:** [https://mtmartincom.github.io/opentoolkit-doc-sanitize/](https://mtmartincom.github.io/opentoolkit-doc-sanitize/)

---

## Key Features

- **True Destructive Redaction (PDFs & Images):** Supports PDF documents as well as ID cards, passports, and photos (`PNG`, `JPG`, `WebP`). Covers sensitive data using **Solid Black**, **Solid White**, or **Pixelate Blur** (with adjustable block size).
- **Complete Metadata & Text Layer Stripping:**
  - **PDFs:** Flattens pages via `PDF.js` + Canvas and assembles a brand-new PDF via `pdf-lib` with empty metadata fields (`Title`, `Author`, `Subject`, `Creator`, `Keywords`).
  - **Images:** Re-encodes pixel buffers through HTML5 Canvas, wiping camera EXIF, GPS coordinates, and device serial tags.
- **Built-in Metadata Inspector & Network Audit:** Inspect hidden metadata tags detected in the source file before sanitizing, and verify via `performance.getEntriesByType("resource")` that every loaded module is `[SAME-ORIGIN]`.
- **Multi-Page Batch Tools:** Apply repeated redaction boxes (such as headers or footers) across all pages with one click.

---

## Project Structure

```text
├── index.html       # Semantic markup, CSP headers, and native <dialog> modals
├── styles.css       # Theme tokens, CSS Grid workspace, and responsive rules
├── app.js           # Pointer-event redaction canvas, pixelation engine, and pdf-lib assembly
├── favicon.svg      # Vector brand icon for MIA · OpenToolkit / DOC-SANITIZE
├── LICENSE          # Source-available & personal use license terms
├── README.md        # Project documentation
└── vendor/
    ├── pdf.mjs              # Self-hosted Mozilla PDF.js core library
    ├── pdf.worker.mjs       # Self-hosted Mozilla PDF.js Web Worker
    └── pdf-lib.esm.min.js   # Self-hosted pdf-lib binary PDF builder

    Running Locally
Bash

python3 -m http.server 8080

Then open http://localhost:8080 in your browser.
License

Copyright © 2026 MTMartin (MIA · OpenToolkit). Free for personal use on the official site and open for code inspection. Commercial use, re-hosting, and redistribution are prohibited. See LICENSE for full terms.
