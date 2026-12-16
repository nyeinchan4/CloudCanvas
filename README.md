# CloudCanvas Public

This is a prebuilt, public Cloudflare Workers release. The home page, visualizer, whiteboard and sharing work without a CloudCanvas account. No password or secrets file is needed.

## Deploy

Use Node.js 24 and npm. Enable R2 and configure workers.dev in your Cloudflare account. Check that the cloudcanvas Worker name is available or belongs to the deployment you intend to update. Use a dedicated private cloudcanvas-rooms bucket. If changing the bucket name, update both wrangler.json and the bucket script in package.json.

Extract the zip and run these commands inside CloudCanvas-Public.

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
