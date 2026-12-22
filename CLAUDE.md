# Wardrobe

Personal clothing catalogue running entirely on Cloudflare. See `README.md` for how it works and how to deploy.

- Before changing anything a person sees, read `docs/UX.md` and follow its principles, naming standard and checks.
- Item names, types and categories are defined only in `src/names.ts`.
- Run `npm test` and `npm run typecheck` before committing.
- The live app holds real data and pays per image. Test locally, and ask before deploying or changing live items.
