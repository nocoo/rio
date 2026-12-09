# Deployment and operation

Status: deployed on 2026-09-20. Both local Hermes profiles are connected and verified. See [validation](validation.md) for the distinction between live acceptance and fixture-based tests.

Production runs v0.1.0 with Azure Foundry voice, per-agent settings, and secondary text conversations. Both profiles passed real local voice delegation at `rio.dev.hexly.ai`; see [voice setup and evidence](local-voice.md).

## Current resources

| Resource | Value |
| --- | --- |
| Public source repository | `https://github.com/nocoo/rio` |
| Application / Access team | `https://rio.hexly.ai/app` / `nocoo` |
| Human Access audience | `163761e9258c70919bb5f4044e5408152f7985e7eb08e2d39e6905bd9a0c8b29` |
| Worker | `rio` |
| D1 | `rio`, ID `065e4bc6-f491-4c1d-aac0-faba31ef70b6` |
| Named Tunnel | `rio-mbp`, ID `a41af912-2015-4072-bbff-a05ec02037b7` |
| Mongo / default | `rio-tun-mongo.hexly.ai` → `http://127.0.0.1:8642` |
| Cherry / cherry | `rio-tun-cherry.hexly.ai` → `http://127.0.0.1:8643` |
| Local application | `https://rio.dev.hexly.ai/app` → `http://127.0.0.1:7054/app` |
| Liveness monitor | Uptime Kuma `rio`, ID 95, group `Host: Cloudflare Worker` |

These are resource identifiers, not credentials. Per-profile keys, Access service-token secrets, the connector token, and the Worker encryption key are stored privately. The service tokens created for this deployment expire on 2027-09-20.

## Prepare an existing Hermes gateway

1. Identify its profile home, existing supervisor, current version, active tasks, and listeners. Preserve the original configuration and environment in a private backup.
2. Allocate a free loopback port. This machine reserves 8642 for default and 8643 for cherry in the `rio-local-ports` nmem record.
3. Merge the following into that profile's existing configuration. Use 8643 for cherry:

   ```yaml
   gateway:
     api_server:
       enabled: true
       host: 127.0.0.1
       port: 8642
   ```

4. Give the profile its own high-entropy `API_SERVER_KEY` in its private `.env` file, mode `0600`. Environment values override YAML settings, so inspect existing `API_SERVER_*` overrides. Do not commit or expose the key in command arguments.
5. Reload using the existing supervisor after checking active work. Do not start a competing process for the same profile. This deployment retains `ai.hermes.gateway` for default and the original Herdr supervision for cherry.
6. Authenticate to `/health/detailed` and `/v1/capabilities` locally. Verify `gateway_state: running` and support for run submission, status, SSE, stop, steer, approval responses, sessions, and durable run idempotency.

The validated installed Hermes version is 0.21.1. Capability checks, not the version label alone, decide compatibility. The ignored 0.21.3 reference checkout is not the running installation.

## Create a named Tunnel and protect each origin

Infrastructure is configured with Cloudflare tools; Rio Settings only saves the runtime connection.

1. Inspect existing DNS, Tunnels, and Access applications before choosing names. Use the approved single-level `rio-tun-mongo.hexly.ai` and `rio-tun-cherry.hexly.ai` hosts. They work with the zone's edge HTTPS; Advanced Certificate Manager was not enabled or purchased.
2. Create a self-hosted Access application for each gateway hostname. Give each one a separate service token and a **Service Auth** policy (`non_identity` in the API) allowing only that token. Publish neither gateway with a Bypass policy.
3. Create a remotely managed named Tunnel for the machine. Store its connector token in a private file, not a shell argument or public configuration.
4. Add two ingress routes to the existing loopback services, followed by a `http_status:404` catch-all. For each route, require origin-side Access validation with team `nocoo` and that gateway application's own audience:

   ```json
   {
     "hostname": "rio-tun-mongo.hexly.ai",
     "service": "http://127.0.0.1:8642",
     "originRequest": {
       "access": {
         "required": true,
         "teamName": "nocoo",
         "audTag": ["<mongo-service-application-audience>"]
       }
     }
   }
   ```

   Repeat for cherry with its own hostname, port, and audience. Do not use the human Rio audience for the gateway applications.

5. Route each proxied DNS hostname to `<tunnel-id>.cfargotunnel.com`. Configure Access before publishing the route.
6. Run the connector using a token file. This deployment uses a user LaunchAgent, `ai.hexly.rio.tunnel`, with:

   ```sh
   cloudflared tunnel --no-autoupdate --metrics 127.0.0.1:0 --loglevel info run --token-file ~/.config/rio/tunnel.token
   ```

   Connector logs are in `~/Library/Logs/rio/tunnel.log`; the LaunchAgent is in `~/Library/LaunchAgents/ai.hexly.rio.tunnel.plist`. Its metrics listener is loopback-only with an automatically assigned port.

7. Test each public HTTPS origin: missing Access token must fail; a valid Access token with the wrong Hermes key must fail; both correct credentials must succeed. Cross-profile token/key combinations must fail as well.

Use a named Tunnel for SSE. Quick Tunnel is not the supported transport. Keep gateway listeners on loopback and preserve unrelated connectors. Machines with different identities must not share interchangeable HA replicas for one gateway route.

## Configure and deploy the Worker

1. Provision the D1 database and set its binding in `wrangler.jsonc`. Apply all numbered D1 migrations, including `0005_tool_approvals.sql`, and retain the `VOICE_SESSIONS` SQLite Durable Object binding/migration declared in `wrangler.jsonc`. Migration 0005 adds per-gateway and per-run approval modes with `ask` defaults and exact-request approval receipts.
2. Protect `/app`, `/app/*`, `/api`, and `/api/*` on `rio.hexly.ai` with the existing `rio-auth` human Access application, keeping the more specific `/api/live` bypass. Leave the homepage and static assets public. Follow the [Access path guide](access.md), retain the audience, and keep Cookie Path Attribute disabled. The Worker independently verifies issuer, audience, signature, expiry, and human identity. Keep alternate `workers.dev` and preview URLs disabled.
3. Create a random 32-byte, base64-encoded encryption key and set it as the `ENCRYPTION_KEY` Worker Secret using Wrangler's secure prompt or file input. Keep a private recovery copy. Do not put it in `vars` or overwrite it after credentials have been saved without re-encrypting the records.
4. Run the checks and deploy:

   ```sh
   bun run check
   bun run test:browser
   bunx --no-install wrangler d1 migrations apply rio --remote
   bun run deploy
   ```

   On this machine, Wrangler needs the existing explicit HTTPS proxy for reliable management API access:

   ```sh
   HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890 bun run deploy
   ```

5. Confirm deployment output contains no `LOCAL_DEV` variable. Static assets must still run through the Worker first.
6. Open `/app`, sign in to Rio, and use **Settings → Your agents** to add each connection. Enter its display name, machine, profile, HTTPS origin, Access client ID/secret, and Hermes API key. Saving and testing are distinct actions.
7. Use **Test connection** for each profile, then select that agent from the conversation page. Diagnostics are readiness checks and do not call a language model.

Credential fields are write-only. Leave them empty when editing to retain saved credentials. Once a gateway has conversations, add another connection to target a different machine or profile.

## Local development

The nmem allocation is: dev 7054, Playwright 17054, reserved BDD 27054, inspector 37054. Browser tests disable the inspector to avoid collisions. The existing Caddy mapping serves `rio.dev.hexly.ai` with the machine's existing wildcard certificate; no new trust-store or hosts changes are required.

Create `.dev.vars` from `.dev.vars.example`, supply a separate local encryption key, set file mode `0600`, apply local migrations, and run `bun run dev`. `LOCAL_DEV` belongs only in this ignored file. Local D1 uses the `local-developer` owner and is independent of production. Both real gateway bindings are configured in the current local database.

Open `/app` and configure **Settings → Voice connection** to save the Azure endpoint, deployment, and API key. Configure voice, prompt, and tool approval mode separately under **Settings → Your agents**. These settings are separate from production. The native Durable Object coordinator needs no additional local bridge, Hermes process, or listening port.

## Monitoring and diagnosis

`GET https://rio.hexly.ai/api/live` returns status, service, version, and deployment revision. The existing Access liveness bypass covers this path. Other API routes and `/app` remain protected; the product homepage and static assets are public.

Uptime Kuma checks this URL every 60 seconds for the exact keyword `"status":"ok"`, accepts only 200–299 responses, verifies TLS, and follows no redirects. The monitor has no notification destinations. It verifies Worker liveness, not whether the Mac, Tunnel, Hermes, or model provider is ready.

For chat failures, inspect these layers in order:

1. Rio login and the authenticated `/api/me` response.
2. Gateway **Test connection** result and timestamp.
3. Rio's dedicated Tunnel connector and its log.
4. The appropriate loopback listener and existing Hermes supervisor.
5. The run's status, pending approval, and Hermes provider/tool configuration.

Use error/request IDs for correlation. Never log raw credentials or resubmit an uncertain task with a new request ID. After a browser disconnect, reopen the conversation from history and poll the original task; a second event subscription returns 409 by design.

For voice, recover `/api/voice/sessions/current` or the original call's `/status` before trying again. Confirm its final state and usage. Creation and sideband attachment are separate steps: Azure's resource key belongs in the `api-key` header for attachment, without query credentials or redirect following. A browser must also be able to reach Azure media directly; healthy Worker and Tunnel checks do not prove that path.

The private operational directory is `~/.config/rio`, mode `0700`. Evidence and helpers there must not be copied wholesale into this public repository. The skill's stored Uptime Kuma password was stale during setup; the monitor was created through an already-authenticated browser without changing passwords.

## Rollback

- Stop Rio-created active tasks and confirm their terminal status before withdrawing connectivity.
- Roll back the Worker version if needed. Preserve D1 and the encryption key so existing connection records remain readable.
- For full removal, disable only Rio's connector, revoke its service tokens, and remove only its own DNS/Access/Tunnel resources.
- Restore the profile configuration backups through the existing supervisors and confirm other Hermes platforms still work.
- Clean up recorded test fixtures separately. Do not delete original conversations, memory, profiles, certificates, or unrelated Cloudflare resources.

Before each deployment, check `/api/voice/sessions/current` and wait for any owner-operated call to end. Preserve saved provider credentials and the encryption key. Local and production configurations remain separate. Remaining device acceptance is tracked in [voice validation](local-voice.md).
