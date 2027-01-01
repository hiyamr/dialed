# Dialed

An espresso journal for your phone. You log a shot, and it tells you how it came out and what to change next time. It knows which way your grinder goes finer, so the advice fits your own dial.

## What it does

Dialed walks you through each coffee: set the grind, time the shot, weigh the cup. From the weight and time, it works out one thing to change next.

You can compare two shots side by side, chart how grind affects time, or ask the AI, which can see your recent shots. If you lose signal it keeps working, then syncs when you're back online.

## Screenshots

### Dial it in

| What to change next                                                                                                               | Step by step                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="screenshots/today.png" alt="Today screen: a dial of grind settings, suggesting 11 after a fast shot at 12" width="280"> | <img src="screenshots/brew.png" alt="First of three brewing steps: turn the grinder from 12 to 11 and weigh 18 g of beans" width="280"> |

### Look back

| How a shot came out                                                                              | Journal                                                                                                             |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| <img src="screenshots/shot.png" alt="A good shot: 36 g in 28.5 seconds at grind 11" width="280"> | <img src="screenshots/journal.png" alt="Journal list with each shot marked too fast, good or too slow" width="280"> |

### Spot the pattern

| Two shots side by side                                                                                   | Charts                                                                                                |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| <img src="screenshots/compare.png" alt="Two shots compared by grind, time, flow and liking" width="280"> | <img src="screenshots/charts.png" alt="Scatter chart of shot time against grind setting" width="280"> |

## Built with

| Part     | Tools                                                          |
| -------- | -------------------------------------------------------------- |
| App      | React, TypeScript, Vite, Tailwind, IndexedDB (installable PWA) |
| Backend  | AWS Lambda, API Gateway, DynamoDB, S3, SQS, Cognito            |
| AI       | Amazon Bedrock (Nova Lite)                                     |
| ML       | Python, scikit-learn, SageMaker, Step Functions                |
| Delivery | AWS CDK, GitHub Actions, Playwright, Vitest                    |

## Worth a look

- [Offline sync](apps/web/src/lib/store.ts): saves go to the phone first, then a queue. Retrying never creates duplicates, and if two edits clash, it asks which one to keep.
- [AI checks](apps/api/src/app.ts): if the AI says to turn the grinder the wrong way, the app throws that answer out and uses its built-in rules. Monthly limits cap the cost.
- [Shot-time model](apps/api/src/jobs.ts): it's only used if it beats a simple median on shots it hasn't seen.

## Run it

Needs Node 24+ and pnpm.

```sh
pnpm install
pnpm dev     # http://localhost:5173, sign in with any name
pnpm test    # unit tests
pnpm e2e     # browser tests, phone and desktop
```
