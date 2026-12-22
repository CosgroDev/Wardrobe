# Wardrobe

A digital wardrobe that runs entirely on Cloudflare. Add photos of your clothes and everything else is
automatic: each item is identified, given a clean image on white, and filed by category.

- **Clothes** get an "ironed" AI image, which a second AI compares with the photo. If it does not match well, it is
  made once more with the mistakes pointed out, and if still not right the item is marked "Check".
- **Names are standard**: team or brand, main colour, type, such as "Vans black trainers". The rule is in `src/names.ts`.
- **Shoes and accessories** are shown by themselves, without the foot, hand or anything else in the photo.
- **Change image** makes a new one, switches to the real photo with its background removed, or goes back to the last image.
- **Size, brand, fabric and fit** are read from labels. Photograph a label straight after its item and the two are
  matched up. Without a label, fit is judged from the cut and size is left blank.
- **Will it fit?** reads a shop's size chart from a screenshot, in Chinese or English, and compares each size with clothes you have
  marked "Fits well" and measured. You confirm the numbers once, then get a size or a "skip". It covers tops, trousers and shorts.
  If you already own something of the same type and colour, it is shown before you buy. When you have bought it, it goes into the wardrobe
  from the shop's own picture, with its size, so there is nothing to photograph.
  The comparison is plain arithmetic in `src/fit.ts`; AI only reads the chart.

| Part | Cloudflare service |
| --- | --- |
| Site and API | Workers |
| Item details | D1 |
| Original and pressed images | R2 |
| Resizing, close-ups and background removal | Images |
| Identifying items and checking images | Workers AI, Gemma 4 26B |
| Pressed images | AI Gateway, OpenAI GPT Image 2.6 Sunburst (backup: Workers AI, FLUX.2 klein 4B) |
| Reading size charts, and finding the item in the screenshots | AI Gateway, Claude Sonnet 5.6 |
| Checking images made from shop pictures | AI Gateway, Claude Haiku 5.5 |
| Reading and pressing in the background | Workflows |
| Sign-in | Access |

Each signed-in email address has its own wardrobe. Without Access in front, the API refuses every request.

## Costs and privacy

Pressed images cost about $0.05 each and are paid from prepaid AI Gateway credits (AI Gateway > Credits Available > Manage).
If credits run out, the simpler backup model is used and those items are marked "Check". Photos of clothes are sent to
OpenAI, through Cloudflare, to make the image. Photos of labels are not.

Reading a size chart costs about $0.02 from the same credits. The screenshot, and any image made from a shop's
picture, is sent to Anthropic through Cloudflare. Your own photos of clothes are not. Your measurements are never sent. Without credits, charts cannot be read, but everything already read still works.

## Develop

    npm install
    npm run dev        # local database and storage, real (billed) AI and Images calls
    npm test
    npm run typecheck

## Deploy

    npm run deploy     # updates the live database, then the app

Live at https://wardrobe.cosgrdale.workers.dev, behind the Cloudflare Access application "Wardrobe". To let someone else
in, add their email address to its policy in Zero Trust > Access > Applications. They get their own, separate wardrobe.

To set it up in another account: create the D1 database and R2 bucket named in `wrangler.jsonc`, deploy, create an Access
application for the Worker, then put the database ID, Access team domain and application audience (AUD) in
`wrangler.jsonc` and deploy again. Until that is done the app refuses every request.
