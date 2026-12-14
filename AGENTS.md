# Repository Guidelines

## Project Structure & Module Organization

This repository contains two independently managed npm projects:

- `matrix/`: Astro blog and multilingual portfolio. Routes live in `src/pages/`, reusable UI in `src/components/`, layouts in `src/layouts/`, and translations in `src/locales/{en,ja,zh}.json`.
- `matrix/src/content/blog/`: Markdown and MDX posts validated by `src/content.config.ts`. Bundled images and fonts belong in `src/assets/`; static files belong in `public/`.
- `ai-chat/`: Cloudflare Worker backend. `src/worker.ts` handles chat requests, rate limiting, and SSE streaming; `src/chat_page.ts` provides its standalone interface.
- `.github/workflows/deploy-matrix.yml` deploys to Vercel production on pushes to `main` and supports manual preview and production deployments.

Follow the additional instructions in `matrix/AGENTS.md` when editing the frontend.

## Build, Test, and Development Commands

Run commands inside the relevant project directory; there is no root npm package. Use Node.js 26 LTS for both projects.

- `npm ci`: install dependencies from each project's lockfile.
- `cd matrix && npm run dev -- --background`: start Astro in the background, as required by its local guide. Use `npx astro dev status`, `stop`, or `logs` to manage it.
- `cd matrix && npm run build`: build the production site into `dist/`.
- `cd matrix && npm run preview`: preview the built site locally.
- `cd ai-chat && npm run dev`: start the local Wrangler server.
- `cd ai-chat && npm run typecheck`: check TypeScript without emitting files.
- `cd ai-chat && npm run deploy`: deploy the Worker to Cloudflare.

## Coding Style & Naming Conventions

Preserve the surrounding style: Astro components commonly use tabs and single quotes; Worker source uses two spaces and double quotes. Both projects enable strict TypeScript checking. No dedicated formatter or lint script is configured.

Use PascalCase component filenames, descriptive camelCase functions, and lowercase hyphenated post filenames. Posts require `title`, `description`, and `pubDate` frontmatter. Keep corresponding translation keys aligned across all three locales.

## Testing Guidelines

No automated test suite or coverage threshold is configured. Validate frontend changes with a production build and browser checks across locales. Validate backend changes with `npm run typecheck` and local requests to `POST /chat`; check streaming, queued responses, and rate-limit rejection when relevant. Describe manual checks in the PR.

## Commit & Pull Request Guidelines

History uses short action-oriented subjects, including `add ...` and occasional `feat(blog): ...` messages. Write concise subjects identifying the affected feature. Keep PRs focused; explain changes, list validation performed, link related issues, and include screenshots for visible UI changes.

## Security & Configuration

Keep local Worker secrets in ignored `ai-chat/.dev.vars`; use `.dev.vars.example` as the template. Never commit API keys or deployment credentials. Review `ai-chat/wrangler.jsonc` for nonsecret Worker configuration.
