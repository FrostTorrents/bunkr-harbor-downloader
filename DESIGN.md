# Bunkr Harbor desktop interface

Mode: Operate. A single download workspace built for repeated desktop use.
User direction: polished dark mode, Rust and Tauri, simple controls.

## Tokens

| Role | Value |
|---|---|
| Background | #121418 |
| Surface | #191c22 |
| Fields | #111318 |
| Divider | #30353f |
| Primary text | #ecedf0 |
| Secondary text | #a6acb8 |
| Accent | #b5c9fa |
| Accent foreground | #131c31 |
| Typeface | Segoe UI Variable, Segoe UI, sans-serif |
| Type sizes | 11, 12, 13, 14, 17, 21, 22px |
| Spacing | 6, 8, 12, 16, 20, 24, 28, 32px |

The composer spans the top: links at left, destination, file types and the
primary action at right. Below it, queue progress and the finish estimate sit
beside per-link states. The root window never scrolls; long link lists and
expanded Activity have internal scrolling. The default window is 1140x680,
with a supported minimum of 760x620. Use native title bars and folder dialogs. Use actual progress
elements with accessible names. Reduced motion disables transitions and the
indeterminate animation. File paths truncate visually with full title text.
Messages use textContent, so remote filenames and diagnostics are plain text.
The lighthouse SVG is the application mark and source for native ICO/PNG assets.

Keep file-type exclusions separate from verified existing-file skips and failures.
Never show complete while selected files remain unresolved. Keep all payment
and donation controls out of the product.
