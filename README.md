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

Chats are saved in `data/chats.json` and generated images in `data/images/`. Delete the `data` folder to clear history.

## Security

- Next.js 16.4.6 (latest, includes the November 2026 security fixes). `npm audit`: 0 vulnerabilities.
- `next/image` and the image optimizer are not used; images are served by a small route that only accepts UUIDs.
- Run it locally only. There is no login, so don't expose it to the internet as-is.
