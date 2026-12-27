# terry-ai

Terry's Python side. For now it is one command: a paper goes in, and a sourced one-minute video script comes out.

## Set up

You need [uv](https://docs.astral.sh/uv/) and Python 3.12 or newer.

```bash
cd ai
uv sync
cp .env.example .env   # then add your keys
```

- `ANTHROPIC_API_KEY`: from the [Claude Console](https://platform.claude.com/). Set a monthly spending limit there.
- `GEMINI_API_KEY`: optional, from [Google AI Studio](https://aistudio.google.com/). The free tier is enough.

## Use

```bash
uv run terry script 2401.01234                               # arXiv ID or link
uv run terry script 2401.01234 --compare gemini-4-hydrogen   # two drafts, pick blind
uv run terry script --pdf paper.pdf                          # a PDF on your computer
uv run terry script --help
```

Each run prints the brief, the script with its evidence, an AI review, captions and the cost. It also saves them as Markdown and JSON in `output/`, which git ignores.

## How it works

1. `papers.py` gets the title, abstract and PDF text from arXiv.
2. The cheapest model writes a brief from the abstract. That is Gemini 3.5 Flash-Lite with a Gemini key, and Claude Haiku 5.5 without one.
3. The script model (Claude Opus 5.6 unless you choose another) reads the whole paper and writes the script, captions and a quote for every claim.
4. `checks.py` looks up each quote in the paper with plain code. ❌ marks a quote that is not there. A ✅ means the quote is real, not that it proves the claim, so read it too.
5. Claude Opus 5.6 reviews the script in a separate call. With `--compare`, it reviews only the winner.

The voice lives in `terry_ai/style/`: `voice.md` holds the rules, and every `example-*.md` file is an approved script that the model learns from. To teach Terry more, add another example file.

## Test

```bash
uv run pytest
```

The tests make no paid calls. They run the real Claude and Gemini libraries against a small local server.
