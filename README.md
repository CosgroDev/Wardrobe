# Wardrobe

A digital wardrobe that runs entirely on Cloudflare. Add photos of your clothes and everything else is
automatic: each item is described, given a clean image on white, and filed by category.

- **Clothes** get an "ironed" AI image. Three versions are made, each is compared with the photo, and the closest
  is kept. If none scores well, it tries once more with the mistakes pointed out, then marks the item "Check".
- **Shoes and accessories** use the real photo with the background removed. Any item can be switched to this.
- **Size, brand, fabric and fit** are read from labels. Photograph a label straight after its item and the two are
  matched up. Without a label, fit is judged from the cut and size is left blank.

| Part | Cloudflare service |
| --- | --- |
| Site and API | Workers with static assets |
| Item details | D1 |
| Original and pressed images | R2 |
| Resizing, close-ups and background removal | Images |
| Descriptions and checking | Workers AI, Gemma 4 26B |
| Pressed images | Workers AI, FLUX.2 klein 4B |
| Sign-in | Access |

Each signed-in email address has its own wardrobe. Without Access in front, the API refuses every request.

## Develop

    npm install
    npm run dev        # local database and storage, real (billed) AI and Images calls
    npm test
    npm run typecheck

## First deployment

1. `npx wrangler d1 create wardrobe` and add the returned `database_id` to `wrangler.jsonc`.
2. `npx wrangler r2 bucket create wardrobe-photos`
3. `npm run deploy`
4. In the Cloudflare dashboard, open the Worker's Access settings, require sign-in, and allow your email address.

Later deployments only need `npm run deploy`.
