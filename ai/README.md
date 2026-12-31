# terry-ai

Terry's Python side. `terry_ai/server.py` is the service that Express calls. There is also a command that turns one paper into one script without the app.

## Set up

`npm run setup` in the top folder installs this part too. The keys come from the `.env` file in the top folder. The app also sends people's own keys with each request (`keys.py`). The keys from `.env` work only for the owner. Without a key, the service answers with samples from `sample_data.json`.

## Use the command

```bash
uv run terry script 2401.01234                               # arXiv ID or link
uv run terry script 2401.01234 --compare gemini-4-hydrogen   # two drafts, pick blind
uv run terry script --pdf paper.pdf                          # a PDF on your computer
uv run terry script --help
```

Each run prints the brief, the script with its evidence, an AI review, captions and the cost. It also saves them as Markdown and JSON in `output/`, which git ignores.

## The service

| File | What it does |
| --- | --- |
| `server.py` | HTTP endpoints. All but `/health` need `INTERNAL_SECRET` |
| `runner.py` | Works through the weekly run, one step at a time, as Express decides |
| `sources.py` | arXiv, Hugging Face, bioRxiv, medRxiv, Hacker News and OpenAlex |
| `jobs.py` | Ratings, briefs, scripts, rewrites and reviews |
| `fields.py` | Sets up a field that someone described in their own words |
| `agent.py` | The paper chat, a hand-written tool loop |

## How a script is made

1. `papers.py` gets the title, abstract and PDF text from arXiv.
2. The cheapest model writes a brief from the abstract. That is Gemini 3.5 Flash-Lite with a Gemini key, Claude Haiku 5.5 with a Claude key, and GPT-6 Luna with only an OpenAI key.
3. The script model (Claude Opus 5.6 unless you choose another) reads the whole paper and writes the script, captions and a quote for every claim.
4. `checks.py` looks up each quote in the paper with plain code. ❌ marks a quote that is not there. A ✅ means the quote is real, not that it proves the claim, so read it too.
5. Claude Opus 5.6 reviews the script in a separate call. With `--compare`, it reviews only the winner.

The app asks for a style before each script. The suggestions are in `server/styles.js`, and people can also write their own structure. The chosen structure goes into the prompt, but never overrides the rules for facts.

The voice lives in `terry_ai/style/`. `voice.md` holds the rules for every script, and `structure.md` is the home style ("The honest take"), used when no other is chosen. `owner/` holds the owner's own version of the home style and an approved script that the model learns from. Only the owner's scripts use it. Everybody else's scripts follow what that person wrote about their voice, which Express sends as `speaker`.

## Test

```bash
uv run pytest
```

The tests make no paid calls. They run the real Claude, Gemini and OpenAI libraries against a small local server.
