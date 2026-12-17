# CloudCanvas Public

CloudCanvas runs on Cloudflare Workers. The home page, visualizer, whiteboard and sharing work without a CloudCanvas account. No password or secrets file is needed.

## Development

Use Node.js 24. Start a feature branch from develop. Commit the source and regenerated client assets together, then open a pull request for review. Keep master as the production branch.

```bash
npm ci
npm run build
npm test
npm run check
```

The visualizer starts at app.js. The React whiteboard starts at board.jsx. The build scripts regenerate dist/client/app.js, board.js, editor.css and the bundled fonts. HTML, custom styles and icon catalogs are maintained directly under dist/client. The Worker entry point is worker.js and the room handler lives in dist/server/index.js.

CI checks for stale generated assets, runs the tests, performs a Worker dry run and exercises encrypted rooms using local R2. CI needs no deployment credentials. The existing Workers connection can keep deploying the checked-in dist directory with npx wrangler deploy. The npm deploy and dev scripts also rebuild automatically.

### Offline data

- schema.json comes from @aws-cdk/aws-service-spec 0.1.242. Regenerate with `python3 scripts/spec.py /path/to/db.json.gz`.
- aws.js contains AWS Architecture Icons from aws-icons 3.3.0. See dist/client/THIRD-PARTY.txt for attribution.
- To regenerate the whiteboard catalogs, extract @markdown-viewer/drawio2svg@1.5.5 and @threeveloper/azure-react-icons@1.1.1 into separate directories with React available to the latter. Run `node scripts/icons.mjs DRAWIO_PACKAGE_ROOT AZURE_PACKAGE_ROOT`.

## Deploy

Use Node.js 24 and npm. Enable R2 and configure workers.dev in your Cloudflare account. Check that the cloudcanvas Worker name is available or belongs to the deployment you intend to update. Use a dedicated private cloudcanvas-rooms bucket. If changing the bucket name, update both wrangler.json and the bucket script in package.json.

Run these commands from the repository root. Skip bucket creation for an existing deployment.

```bash
npm ci
npm run check
npx wrangler login
npx wrangler whoami
npm run bucket
npm run deploy
```

Only the deployer signs in to Cloudflare. Skip npm run bucket if the dedicated bucket already exists. Use the URL printed at deployment. For future updates use npm run deploy. If replacing the password version, remove any remaining CANVAS_PASSWORD secret from your Worker settings and retire old live links. External access policies on a custom domain can still require authentication.

## Privacy and migration

- Local boards and collections remain in the current browser profile for this origin. Anyone sharing that profile can open them. Use separate profiles on shared computers. Private browsing may discard data on close.
- Before changing domains, use Sync Drive → Download backup at the old site. At the new site use Sync Drive → Restore file. Confirm your board counts before clearing any browser data.
- Only Google Drive backup and restore require Google authorization. To enable them for other users, authorize the deployed HTTPS origin on the existing Google OAuth web client and configure the consent audience for the intended users. A Google app in testing can restrict access. Never include a client secret.
- Each Drive action prompts for an account. All boards in the current browser profile are included in an upload to the selected account. Changing Google accounts does not change the local workspace. Restore adds copies. Keep backups private as they are unencrypted. Drive tokens stay in memory and Drive traffic goes directly to Google.
- Share creates an encrypted snapshot of the selected board in R2. Anyone with the full invitation link can join and edit. Keep the bucket private. End sessions when finished. Use fresh links after migration.
- Public usage can incur costs. Room creation is rate limited by IP. Monitor Workers and R2 usage and configure a retention policy for abandoned board/ objects if desired. Expiration ends old sessions.

## Local verification

In one terminal run npm run dev -- --port 8813 and in another run node smoke.mjs. This tests anonymous access and two encrypted rooms against local storage. It does not contact Google.

## Whiteboard AI (MCP)

Open a local board, select **AI** before **Share**, then **Connect for 24 hours**.
Use a client supporting Streamable HTTP and custom headers. Paste the URL and
set the Authorization header to `Bearer <token>` or copy the JSON configuration
for clients using `mcpServers`. Keep the token out of Git and chat. Replace
the configuration after expiry. No AI model or subscription is bundled.

Try asking your client to use draw_diagram to draw three labeled rectangles
for a load balancer, API and database, connected by arrows. Each batch can
contain 80 editable elements. Shape coordinates start at the top left,
relative to the center of the board when connected. Lines use endpoints
and are not bound to shapes. list_drawings returns submissions only.

Keep the board open in one tab. It polls every three seconds and picks up
pending batches when reopened before expiry. Existing board contents and
Drive credentials stay local. Access credentials are stored in this browser
profile. Anyone with the agent token can append drawings and read submitted
batches. The Worker stores batches (including labels) in a per-session SQLite
Durable Object with a cleanup alarm. The 24-hour deadline is enforced even
if cleanup is delayed. Use **AI → Revoke** before deleting a board or clearing
browser storage. Revocation removes queued data and leaves applied edits intact.
Shared live rooms do not expose this control.

Deploy the Worker and assets together with the AI_BOARDS binding and v1
migration in wrangler.json. Polling and storage count toward Cloudflare usage.
