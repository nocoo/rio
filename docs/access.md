# Public website and private application

Rio serves a public product homepage at `https://rio.hexly.ai/`. Voice, text, agent configuration, and provider settings live in the private application at `https://rio.hexly.ai/app`.

## Route contract

| Path | Access |
| --- | --- |
| `/` | Public product introduction |
| `/assets/*`, `/images/*`, `/rio-parrot.png` | Public frontend code, styles, fonts, and artwork; no owner data |
| `/robots.txt`, `/sitemap.xml` | Public discovery metadata |
| GET `/api/live` | Public liveness metadata |
| `/app`, `/app/*` | Human login required before serving the app document |
| `/api`, `/api/*`, except GET `/api/live` | Human login and Worker JWT verification required |

The public page never fetches private APIs or requests microphone access. Its conversation buttons navigate to `/app`, where Access starts the login flow. Frontend code is intentionally public; credentials, conversations, and settings require independently authenticated API requests.

## Cloudflare Access configuration

Edit the existing self-hosted application **`rio-auth`** in team **`nocoo`**. Keep this application, its identity providers, and its existing Allow policies.

- Application ID: `3b690bb5-940b-4afb-9773-e7c86efcb0f3`.
- Audience: `163761e9258c70919bb5f4044e5408152f7985e7eb08e2d39e6905bd9a0c8b29`.

Replace the existing whole-host entry `rio.hexly.ai` with these four public hostname/path entries:

```text
rio.hexly.ai/app
rio.hexly.ai/app/*
rio.hexly.ai/api
rio.hexly.ai/api/*
```

For each entry, use subdomain `rio`, domain `hexly.ai`, and the corresponding path. Remove entries with an empty path or `/*`; those would protect the homepage again. A wildcard child path such as `/app/*` does not cover its parent `/app`, so retain both entries.

Keep **Cookie Path Attribute disabled**. The authorization cookie must reach both `/app` and `/api` after one login. Creating separate applications for those paths would introduce different audiences and is not the supported configuration.

Keep the existing **`shared-bypass`** liveness entry for `rio.hexly.ai/api/live`. Its more specific path takes precedence over `/api/*`. No additional Bypass application is needed for the homepage or assets. The two gateway Service Auth applications and Tunnel hostnames remain independent.

Deploy the route-aware Worker before narrowing Access: the older Worker required authentication for the homepage too. The owner applied the Access change for this release; the agent deployed the Worker without modifying Access policies.

## Verification

Use a fresh private browser window with no Rio login cookie:

1. `/` and its images load without a login prompt.
2. **Sign in** and **Let's talk** navigate to `/app`, then through `nocoo.cloudflareaccess.com` to the configured identity provider. The current setup continues to Google sign-in.
3. `/api/me`, `/api/gateways`, and `/api/voice/settings` do not return private data without authentication.
4. `/api/live` returns HTTP 200 and the expected release revision without redirects.
5. After login, `/app` and private APIs return HTTP 200; agent and provider settings load through the same login session.

The Worker also rejects forged/expired tokens, incorrect audiences, alternate hosts, and cross-owner resource access. The private document and APIs use `no-store` and `noindex`; those headers do not replace authentication.

## Rollback

Restoring the whole-host `rio.hexly.ai` entry to the existing `rio-auth` application temporarily protects the public introduction again. Before rolling back to a Worker predating the public/private split, restore that original Access scope as well; the old Worker expects an Access assertion on `/` and assets. Keep the liveness exception and the existing audience.

## References

- [Cloudflare Access application paths and precedence](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)
- [Authorization cookies and Cookie Path Attribute](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/)
- [Self-hosted public applications and origin validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)
