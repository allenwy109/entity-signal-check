# Entity Signal Check

Entity Signal Check is a small, deterministic audit for entity signals published on a company website. It checks homepage metadata, Organization JSON-LD, an About page, `/llms.txt`, and AI crawler rules in `robots.txt`. The report applies criteria C1 through C9 and shows the source evidence used for every result.

This checks signals on your own site only. It does not query ChatGPT, Claude or any AI engine, and does not show why an AI answer links elsewhere.

## Local setup

Requires Node.js 20 or newer.

```sh
npm install
npm run dev
```

Open `http://localhost:3000`. Verification commands:

```sh
npm run typecheck
npm test
```

## API

Send JSON to `POST /api/check`:

```sh
curl -X POST http://localhost:3000/api/check \
  -H 'Content-Type: application/json' \
  -d '{"companyName":"Example","websiteUrl":"https://example.com","description":"An example company"}'
```

For quick testing, `GET /api/check?companyName=Example&websiteUrl=https%3A%2F%2Fexample.com` is also supported. Requests are limited to 10 per minute per client IP. Inputs are processed in memory and are never persisted.

## Zero-cost design and deployment

The browser app is static HTML, CSS, and JavaScript in `public/`. The API is a Node serverless function in `api/check.ts`. Runtime code uses only platform APIs and has zero runtime npm dependencies. `vercel.json` configures the function for Vercel Hobby free tier constraints. The local server uses the same API handler as deployment.

Network requests are protected by URL and DNS checks, redirect validation, timeouts, and a 2 MB response limit.

Contact: [aiotfy.com/contact](https://aiotfy.com/contact)
