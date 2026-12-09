# Bunkr Downloader

<!-- impeccable:product-schema 1 -->

## Platform
web

## Stack
Windows desktop app using Rust and Tauri, explicitly requested by the user.
The existing gallery-dl extraction engine remains a bundled helper process.
The frontend uses HTML, CSS and JavaScript inside the Tauri WebView.

## Users
People downloading multiple Bunkr albums and videos to local folders.

## Product Purpose
Paste links, select a folder, count matching files before downloading, then
track remaining files, current transfer and estimated completion of the queue.

## Capabilities and Constraints
Preserve video filtering, Stop, partial downloads and duplicate skipping.
Publish source openly on GitHub. No donation or payment links.

## Brand Commitments
Simple, polished dark mode. Rust was a technology choice, not a rustic theme.
No decorative illustrations or marketing surface is needed for this utility.

## Evidence on Hand
Existing worker.py and eight tests. Live Bunkr extraction remains unverified.
