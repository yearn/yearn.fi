# Wrapped launch validation

Wrapped uses an independent Vercel project rooted at `apps/wrapped`. The proposed public origin is `https://wrapped.yearn.fi`. Set `NEXT_PUBLIC_APP_URL` to the approved origin and register its host in Plausible. Links, PNG footers, analytics and preview images all use that origin. With the variable unset, Vercel builds use `VERCEL_PROJECT_PRODUCTION_URL`. The app serves at the root of its host.

## Staging capacity and personas

Use a representative private TSV of distinct 2026 depositors. Each line contains a wallet and optionally its IANA time zone. The checker classifies personas in the supplied time zone, with UTC as the default. Keep the sample outside the repository. Include wallets with warm and cold histories. The test reads live recaps, which can populate the ordinary holdings cache.

```sh
bun apps/wrapped/scripts/checkLaunch.ts --wallets /tmp/wrapped-sample.tsv \
  --origin "$WRAPPED_STAGING_ORIGIN" --rps-per-route "$EXPECTED_RPS" \
  --max-uncached-in-flight "$APPROVED_CONCURRENCY" --max-uncached-error-rate 0.01
```

Start at low concurrency. Increase in agreed steps using fresh cold wallets and the same traffic model. The checker caps all scheduled recap requests at the declared cold limit because a wallet's cache state is known only after a response. Read `X-Wrapped-History-Cache` from the deployed holdings producer through the Wrapped proxy. A hit reused a settled protocol-return snapshot. A miss started a calculation. Shared means the request joined ongoing work. The reported concurrency is the peak of overlapping client requests in each group. Compare it with staging function and upstream metrics to establish the safe number of simultaneous builds across instances.

The latency measurements include the full recap, pricing, identity loading and download. At least 95% of cached responses must finish within three seconds. New builds must stay within the specified error budget and concurrency limit. Both cohorts must be present. Unclassified responses, errors on shared requests, or missed request-rate targets fail the check. The checker then replays signed persona and summary image URLs at the requested rate and checks their PNG responses. A passing persona sample contains at least 500 successfully classified wallets and no persona above 40%. Single-source traffic also consumes the normal ingress quota. Use the approved staging traffic model.

Before launch, verify the main production Yearn project has working persistent holdings Redis credentials (`UPSTASH_REDIS_REST_URL_PORTFOLIO` and `UPSTASH_REDIS_REST_TOKEN_PORTFOLIO`) and that a repeat settled-history request hits the cache across instances. The app's source cannot establish the production setting. Depositor backfill is deferred.

## Signing and rate limits

Set a stable server-only `WRAPPED_SHARE_SECRET` in each environment. Generate it with `openssl rand -hex 32`. Rotating it makes earlier links show the generic preview. Enable `WRAPPED_LAUNCHED=1` on the release build to allow indexing and require a signing key and working limiter store.

Configure `WRAPPED_RATE_LIMIT_REDIS_URL` and `WRAPPED_RATE_LIMIT_REDIS_TOKEN` for Upstash REST. Limits are independent per client per minute: 30 for recap GET/POST, 120 for short links, and 120 for OG images. Keys contain an HMAC of the Vercel ingress IP and expire after 60 seconds. The quota response is 429. During a store outage, short links continue to redirect. Recaps and image generation return 503 with a retry interval to protect upstream capacity. A verified ENS image has a one-minute browser cache and five-minute shared cache. The main holdings API retains its Vercel Firewall rules.

## Featured vault

The current editorial selection is Ethereum yvUSDC-1. Production builds read Kong's humanized closing price per share for the last completed UTC date in 2026. The app computes the period return and annualized return from that observation and the January 1 opening PPS. For offline builds a checked observation is usable only if it matches the required date. A missing observation for any other date fails the build. After year end, keep the confirmed December 31 observation with the opening PPS for reproducible archived builds. Confirm the vault selection with product before launch. [Kong PPS history](https://kong.yearn.fi/api/rest/timeseries/pps/1/0xBe53A109B494E5c9f97b9Cd39Fe969BE68BF6204)
