// Vercel Function entry. The handler lives in apps/api/src/vercel-handler.ts and is
// pre-bundled (with the @phantom/* workspace packages, which ship TypeScript source)
// into api/_phantom-api.mjs by `npm run build:api`.
export { default } from "./_phantom-api.mjs";
