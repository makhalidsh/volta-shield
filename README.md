# فولتا شيلد — Volta Shield

Arabic RTL cash-on-delivery (COD) landing page for the Volta Shield 2-in-1 electric mosquito racket, built for shoppers in Morocco.

## Stack

- React 19 + TypeScript + Vite
- GSAP + ScrollTrigger and Lenis for scroll motion
- Three.js interactive 360° product model (lazy-loaded when the order section approaches the viewport)
- Self-hosted Cairo (WOFF2) + DM Sans / DM Mono fonts

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Checks & production build

```bash
npm run lint   # TypeScript check
npm run build  # static output in dist/
npm run preview
```

## Order flow

1. Visitor chooses finish (أبيض مطفي / رمادي داكن / أخضر معدني) and pack (1, 2, or 3 rackets).
2. Items are added to a persistent bag drawer (saved in `localStorage`).
3. Visitor enters name, WhatsApp phone, city, and address. Validation is field-level and inline.
4. Nothing is sent to a server. The "order" step prepares a pre-filled WhatsApp message and shows a review screen; the customer must explicitly press **أرسل الطلب عبر واتساب الآن** to open WhatsApp and send it.
5. Bag contents, customer draft, theme preference, and the prepared order are restored after a refresh.

Store WhatsApp number: **+212 666 330 804** (`212666330804`). There is no backend, payment gateway, or analytics.

## Content notes

- Confirmed price: **199 MAD** for one racket + charging base. Bundle prices shown in the UI (2 rackets for 349 MAD, 3 for 499 MAD) are inherited from the original design and should be confirmed by the store owner.
- Testimonial cards in the reviews section were added as sample/illustrative content. Replace them with real customer reviews before launch, or remove the section.
- Delivery is free to all Moroccan cities, cash on delivery. No return/warranty promise is displayed.

## Assets

- Optimized product photos and precomputed transparent cutouts: `public/assets/images/*.webp` (responsive 900w / 1376w scenes; 896×1200 cutouts).
- Original source JPGs: `src/assets/images/` (kept for future edits; not shipped in the bundle).
- Fonts: `public/assets/fonts/`.
- Social share image: `public/og-image.jpg` (1200×630).

## Key files

- `src/App.tsx` — page sections, bag/order state, validation, WhatsApp handoff
- `src/styles/main.css` — design tokens, layout, themes, responsive and reduced-motion styles
- `src/webgl/racket3dModel.ts` — procedural Three.js product model
- `src/webgl/heroCanvas.ts`, `src/webgl/specsCanvas.ts` — ambient canvases
- `PRODUCT.md` — confirmed product facts and voice guidelines
