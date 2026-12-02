# Wrapped launch validation

Supply a representative sample of at least 500 distinct 2026 depositor wallets as a local TSV and select the target deployment and expected request rate. Recaps load on demand.

## Launch measurements

Keep the sample file outside the checkout. The request rate applies to each route. The checker downloads the complete recap, validates its wallet, measures its elapsed time, classifies it using the production persona rules, and fetches a representative OG PNG alongside it. The JSON report contains aggregate timing, errors and persona frequencies. Each TSV line accepts an address and an optional IANA timezone. Wallets without a known timezone are classified using the specified default. Repeat with other timezone assumptions if local-hour personas are sensitive to the choice.

```sh
bun apps/wrapped/scripts/checkLaunch.ts --wallets /tmp/wrapped-sample.tsv \
  --origin "$WRAPPED_STAGING_ORIGIN" --rps-per-route "$EXPECTED_RPS" --time-zone UTC
```

The checker exits nonzero for fewer than 500 distinct wallets, unsuccessful requests, schedule slippage, any persona exceeding 40%, or fewer than 95% of wallet responses completing in under three seconds. It measures service latency through body download and validation. Use the staging ingress limits and source IP distribution that match the intended traffic model. A single source driving more than its per-IP quota exercises throttling.

## Public traffic

Configure `WRAPPED_RATE_LIMIT_REDIS_URL` and `WRAPPED_RATE_LIMIT_REDIS_TOKEN` on the Wrapped deployment for Upstash REST. The proxy applies independent per-minute buckets of 30 recap requests per client and 120 short links. Both reads and bundle posts consume the recap quota. It uses an HMAC of the Vercel-supplied client IP and a 60-second expiry. Self-hosted deployments share a single bucket. The launch setting `WRAPPED_LAUNCHED=1` requires working limiter credentials. A quota violation returns 429 and a storage outage returns 503, each with a retry interval. The main holdings API continues to use its existing Vercel Firewall rules.

The empty deck uses Kong's Ethereum yvUSDC-1 PPS observations from January 1 and December 2, 2026. Its displayed return and annualized rate describe those dates. Refresh the closing observation and its date from Kong if editorial review requires a year-end figure. [Kong PPS history](https://kong.yearn.fi/api/rest/timeseries/pps/1/0xBe53A109B494E5c9f97b9Cd39Fe969BE68BF6204)
