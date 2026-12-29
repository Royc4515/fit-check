# worker

Background removal. Edge Functions call it only through `supabase/functions/_shared/ai/background.ts`. When it is not
set up, past its monthly cap, or fails, the app keeps the plain crop and the user can try again.

## Cloudflare Worker (worker/cloudflare)

`fit-check-cutout` runs Cloudflare Images `segment: "foreground"` (BiRefNet, run by Cloudflare) through the Images
binding. `POST /` with a crop answers the transparent PNG, trimmed to the garment and at most 2048 px; `POST /?op=thumb`
with that PNG answers the light picture the app shows (WebP, at most 800 px, about 35 KB). The Edge Functions store it
under a name ending in `-thumb.png`, whatever its bytes: every reader goes by the bytes (`_shared/media.ts`). Bearer token: the Worker secret `WORKER_TOKEN`.

Cost: free. The free plan includes 5,000 unique transformations a month and refuses the rest (error 9422, answered
as 429) instead of billing; a cutout uses two, and `MONTHLY_CLOUDFLARE_CUTOUTS` stops at 2,400. Measured 2026-11-25
on Roy's photos: 2-4 s a cutout, clean edges, but clothes hanging behind the garment stay
in the cutout, and one transient Images error in six calls, which a retry passed.

Deploy (from a computer with Node; or through the Cloudflare API, as on 2026-11-25):

```
cd worker/cloudflare
npx wrangler deploy
npx wrangler secret put WORKER_TOKEN          # a long random value
```

In Supabase (Edge Functions > Secrets): `CLOUDFLARE_CUTOUT_URL` = `https://fit-check-cutout.<subdomain>.workers.dev`
and `CLOUDFLARE_CUTOUT_TOKEN` = the same WORKER_TOKEN value.
