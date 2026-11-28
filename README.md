# Bedrock Studio

A Next.js chat app on Amazon Bedrock with chat (Kimi K3), image generation (Higgsfield Soul V2) and saved chat history.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

To change any setting, copy `.env.example` to `.env.local` and edit it. Without `AWS_PROFILE`, the AWS SDK uses your `default` profile.

| Variable | Default |
|---|---|
| `AWS_PROFILE` | `default` |
| `AWS_REGION` | `us-west-2` |
| `CHAT_MODEL_ID` | `us.moonshotai.kimi-k3` |
| `HIGGSFIELD_API_KEY` | none (required for images; from https://console.higgsfield.ai) |
| `HIGGSFIELD_IMAGE_MODEL` | `higgsfield-ai/soul/v2/standard` |
| `HIGGSFIELD_RESOLUTION` | `1080p` (`720p` or `1080p`) |

If your profile uses SSO, run `aws sso login --profile <name>` first. Check your identity with `aws sts get-caller-identity --profile <name>`.

## IAM permissions needed

`bedrock:InvokeModel` and `bedrock:InvokeModelWithResponseStream` on Kimi K3 (inference profile and foundation model) in us-west-2. Image generation uses Higgsfield, not Bedrock. The first call to a Marketplace model also needs `aws-marketplace:Subscribe` / `ViewSubscriptions`.

## Where things are stored

- **Locally** (`CHATS_TABLE` / `IMAGES_BUCKET` unset): chats in `data/chats.json`, images in `data/images/`. Delete the `data` folder to clear history.
- **On AWS** (both set): chats in DynamoDB, images in a private S3 bucket. Images are served through short-lived signed S3 links.

## Deploying to AWS Amplify

Resources in us-west-2 (account 831981619011):

| Resource | Name |
|---|---|
| DynamoDB table (keys `pk`, `sk`, on-demand) | `zeus-bedrock-studio-chats` |
| S3 bucket (private) | `zeus-bedrock-studio-images-831981619011` |
| IAM compute role (Kimi K3, the table, the bucket's `images/*`) | `zeus-bedrock-studio-compute` |

Amplify app settings:

- Compute role: `zeus-bedrock-studio-compute`
- Environment variables: `CHATS_TABLE`, `IMAGES_BUCKET`, `HIGGSFIELD_API_KEY`. Don't set `AWS_PROFILE`; the app uses the compute role.
- Build settings come from `amplify.yml`, which copies those variables into `.env.production` for the server at runtime.

Limits on Amplify: chat replies arrive all at once (Amplify doesn't support streaming), and responses can't exceed 5.72 MB.

## Security

- Next.js 15.5.29 (the backport line Amplify supports, released November 2026). PostCSS is pinned to 8.5.34 through `overrides`. `npm audit`: 0 vulnerabilities.
- `next/image` and the image optimizer are not used; images are served by a small route that only accepts UUIDs.
- Run it locally only. There is no login, so don't expose it to the internet as-is.
