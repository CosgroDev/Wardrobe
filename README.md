# Wardrobe

A digital wardrobe that runs entirely on Cloudflare. Upload a photo of a piece of clothing; the app
describes it, makes a clean "ironed" image on white, lets you correct the details, and files it by category.

| Part | Cloudflare service |
| --- | --- |
| Site and API | Workers with static assets |
| Item details | D1 |
| Original and pressed images | R2 |
| Shrinking photos for the models | Images |
| Descriptions | Workers AI, Gemma 4 26B |
| Pressed images | Workers AI, FLUX.2 klein 4B |
| Sign-in | Access |

Each signed-in email address has its own wardrobe. Without Access in front, the API refuses every request.

## Develop

    npm install
    npm run dev        # local database and storage, real (billed) AI calls
    npm test
    npm run typecheck

## First deployment

1. `npx wrangler d1 create wardrobe` and add the returned `database_id` to `wrangler.jsonc`.
2. `npx wrangler r2 bucket create wardrobe-photos`
3. `npm run deploy`
4. In the Cloudflare dashboard, open the Worker's Access settings, require sign-in, and allow your email address.

Later deployments only need `npm run deploy`.
