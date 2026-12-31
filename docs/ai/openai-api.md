# OpenAI API

OpenAI's API, with your own key. You pay OpenAI for what you use, or use the API credits that come with ChatGPT Pro.

## Before you start

- An API key from [platform.openai.com](https://platform.openai.com), with billing set up or [your plan's API credits](#api-credits-with-chatgpt-pro) claimed.
- Being 13 or older; under 18, with a parent's or guardian's permission (OpenAI's rule).

## Setting it up

1. Make a key at [platform.openai.com](https://platform.openai.com).
2. Settings → **AI** → **OpenAI API**: paste the key, read its notes and tick its box. Its **Test** button checks that ClassDash can reach it and get an answer.

## API credits with ChatGPT Pro

ChatGPT Pro includes API credits every month, as much as the plan costs: $100, $200 or $500 (as of December 2026). Free, Go and Plus don't include any. You have to claim them once:

1. In ChatGPT, go to [Settings → Billing](https://chatgpt.com/settings/billing). Your plan has to be at least 7 days old.
2. Find the API credits and pick the API organization that gets them. It has to be one you own, under the same email as your ChatGPT account.
3. Make your API key in that same organization, and paste it into ClassDash as above.

The API side doesn't need a card for these credits (your ChatGPT plan is still paid for as usual). The first month's credits are smaller if you claim partway through your billing cycle, and credits you don't use expire at the end of each one. When they run out, requests stop until the next ones arrive, unless you've bought more credits. OpenAI's page has [the full rules](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions).

## Options

- **API key**: shown masked. Treat it like a password: it's kept in ClassDash's settings on your computer, never logged, and scrubbed out of any error OpenAI sends back.
- **Model**: with none picked, it uses OpenAI's newest fast, cheap model (GPT Luna or mini), so a new one is used without updating ClassDash.
- **Thinking**: low, medium or high, in the picker, for the models that reason (medium unless you pick another).

## What it can do

- Read announcements for homework, and answer in the AI pane and the Grades center.
- Look up your assignments, instructions, announcements and PDFs by itself while answering.
- See images.

## Privacy

OpenAI gets a copy of what ClassDash sends it: announcement text, class names (and teacher names where they're part of one), and whatever it looks up for an answer. It's handled under OpenAI's privacy policy, not ClassDash's.

## Known limitations

- Asking questions and reading announcements each cost a little, taken from your API credits or paid to OpenAI.

## Troubleshooting

- **The Test fails:** check the key, and that your OpenAI account has billing set up or credits left.

## Turning it off

Pick another AI in the picker, or untick its box in Settings → **AI**: a cloud AI is never used without it. Clearing the key works too.

## Details

| | |
|---|---|
| **Introduced** | v2.5.0 |
| **Runs** | In the cloud (OpenAI) |
| **Platforms** | Mac and Windows |
| **Cost** | Paid per use, with your own API key. ChatGPT Pro includes monthly credits |
| **Sees images** | Yes |
| **Thinking** | Low, medium or high, for models that reason |
| **Looks things up** | Yes |
| **Age rule** | 13+, under 18 with a parent's or guardian's permission |
| **Code owners** | None yet |
