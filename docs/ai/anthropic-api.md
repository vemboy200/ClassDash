# Anthropic API

Anthropic's API, with your own key. You pay Anthropic for what you use, or use the API credits that come with Claude Max and Ultra.

## Before you start

- An API key from the [Claude Console](https://console.anthropic.com), with billing set up or [your plan's API credits](#api-credits-with-max-and-ultra) claimed.
- Being 18 or older. Anthropic's own Claude apps are 18+, and apps that let under-18s use Claude need safeguards ClassDash doesn't have, so this one is for people like college students.

## Setting it up

1. Make a key at the [Claude Console](https://console.anthropic.com).
2. Settings → **AI** → **Anthropic API (Claude)**: paste the key, read its notes and tick its box. Its **Test** button checks that ClassDash can reach it and get an answer.

## API credits with Max and Ultra

Claude Max includes $100 of API credits a month and Ultra $200 (as of December 2026). Free and Pro don't include any. You have to claim them once:

1. In a web browser, go to [claude.ai → Settings → Billing](https://claude.ai/settings/billing). New subscribers can claim after 7 days on the plan.
2. Under **API credits**, link a Claude Console organization, or make a new one there. You can't change it yourself later, only through Anthropic's support.
3. Make your API key in that same organization, and paste it into ClassDash as above.

The Claude Console doesn't need a card for these credits (your Claude plan is still paid for as usual). Credits you don't use expire at the end of each billing cycle. When they run out, requests stop until the next ones arrive, unless you've bought more credits or turned on auto-reload. Anthropic's page has [the full rules](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers).

## Options

- **API key**: shown masked. Treat it like a password: it's kept in ClassDash's settings on your computer, never logged, and scrubbed out of any error Anthropic sends back.
- **Model**: with none picked, it uses Anthropic's newest fast, cheap model (Claude Haiku), so a new one is used without updating ClassDash.
- **Thinking**: low, medium or high, in the picker, for the newer models that take it (medium unless you pick another).

## What it can do

- Read announcements for homework, and answer in the AI pane and the Grades center.
- Look up your assignments, instructions, announcements and PDFs by itself while answering.
- See images.

## Privacy

Anthropic gets a copy of what ClassDash sends it: announcement text, class names (and teacher names where they're part of one), and whatever it looks up for an answer. It's handled under Anthropic's privacy policy, not ClassDash's.

## Known limitations

- Asking questions and reading announcements each cost a little, taken from your API credits or paid to Anthropic.

## Troubleshooting

- **The Test fails:** check the key, and that your Anthropic account has billing set up or credits left.

## Turning it off

Pick another AI in the picker, or untick its box in Settings → **AI**: a cloud AI is never used without it. Clearing the key works too.

## Details

| | |
|---|---|
| **Introduced** | v2.5.0 |
| **Runs** | In the cloud (Anthropic) |
| **Platforms** | Mac and Windows |
| **Cost** | Paid per use, with your own API key. Max and Ultra include monthly credits |
| **Sees images** | Yes |
| **Thinking** | Low, medium or high, for newer models |
| **Looks things up** | Yes |
| **Age rule** | 18+ |
| **Code owners** | None yet |
