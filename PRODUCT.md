# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Arabic-speaking shoppers in Morocco browsing on mobile (often on limited data or a slow connection) who want a fast, low-risk way to buy a 2-in-1 electric mosquito racket for home use, paying cash on delivery.

## Product Purpose

Sell the "فولتا شيلد" (Volta Shield) 2-in-1 electric mosquito racket in Morocco. The landing page explains the product, lets visitors choose a finish and pack, collect a cash-on-delivery order, and send the order directly to the store's WhatsApp number. Success means qualified COD orders arriving on WhatsApp.

## Positioning

A 2-in-1 device that works both as a handheld 3000V electric racket and as an automatic night-time UV mosquito trap, sold with free delivery across Morocco and cash on delivery.

## Operating Context

Visitors land on the Arabic RTL page, browse the product story and photos, pick a finish and pack, add it to the bag, and fill in name, phone, city, and address. The order is handed off to WhatsApp via a pre-filled message; fulfillment and payment happen outside this page. The store's WhatsApp number is +212666330804 (212666330804 without the country-code plus).

## Capabilities and Constraints

- Single-page React/Vite app with GSAP scroll animation, Lenis smooth scrolling, and WebGL canvases.
- Arabic RTL interface (`lang="ar" dir="rtl"`); light and dark themes.
- Product configuration: finish (chalk / graphite / sage) and pack selector; bag drawer; COD customer form; order confirmation with WhatsApp handoff.
- Price: 199 MAD per unit is confirmed by the store owner. The code also shows bundle prices of 349 MAD (two rackets) and 499 MAD (three rackets) — treat those as unconfirmed until the owner verifies them.
- Confirmed product claims from existing copy: 3000V output, triple-layer safety mesh, UV night trap mode, USB charging base, 1200 mAh lithium battery.
- Free delivery to all Moroccan cities and cash on delivery.
- The store WhatsApp number in code is `212666330804` (+212 666 330 804). There is no backend; orders are prepared in the page and sent by the customer through WhatsApp.
- No backend or payment gateway: orders are only sent through WhatsApp.
- Deployment target is a static Vite build; no hosting platform is confirmed yet.

## Brand Commitments

- Brand name: فولتا شيلد (Volta Shield).
- Voice: direct Moroccan Arabic sales copy focused on calm nights, instant protection, safety, and risk-free COD ordering.
- Product imagery and copy already exist in `src/assets/images/` and `src/App.tsx`; the site is a demo/practice implementation being prepared for a real store listing.

## Evidence on Hand

- Product photos: optimized WebP assets and precomputed transparent cutouts in `public/assets/images/`; original JPGs kept in `src/assets/images/` for future edits.
- Fonts: self-hosted Cairo WOFF2 and DM Sans / DM Mono in `public/assets/fonts/`.
- Existing copy and product data in `src/App.tsx` and `src/styles/main.css`.
- No verified testimonials, reviews, customer counts, or certifications are backed by evidence; the testimonial cards in the UI are illustrative samples and must be replaced with real reviews before launch or removed.

## Product Principles

1. Make ordering effortless on a phone with one hand.
2. Build trust for a cash-on-delivery purchase before asking for personal details.
3. Keep product facts and price transparent in plain Arabic.
4. Every path to purchase must reach the real WhatsApp number with a complete, accurate order summary.

## Accessibility & Inclusion

Target WCAG 2.1 AA for contrast, keyboard operation, focus visibility, and reduced-motion support. Arabic RTL reading order must be correct throughout.
