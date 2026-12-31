"""terry script 2401.01234: one paper in, one sourced one-minute script out."""

import argparse
import json
import random
import sys
from datetime import datetime
from pathlib import Path

from . import config, prompts, report  # noqa: F401 - config loads the .env file
from .keys import OWNER
from .papers import Paper, PaperError, fetch_arxiv, read_pdf
from .providers import ModelError, Usage, generate
from .schemas import Brief, Review, Script

SCRIPT_MODEL = "claude-opus-5-6"
REVIEW_MODEL = "claude-opus-5-6"


def say(text: str) -> None:
    """Progress goes to stderr, so stdout holds only the result."""
    print(text, file=sys.stderr, flush=True)


def write_script(paper: Paper, model: str) -> tuple[Script, Usage]:
    return generate(OWNER, "Script", model, prompts.script_system(prompts.HOME), prompts.script_prompt(paper), Script)


def compare(paper: Paper, models: list[str], output: Path) -> tuple[Script, str, list[Usage]]:
    """Write one draft per model and let the user pick without seeing the names."""
    say("Writing two drafts...")
    drafts = [(model, *write_script(paper, model)) for model in models]
    random.shuffle(drafts)
    for letter, (_, script, _) in zip("AB", drafts):
        print(f"\n# Draft {letter}\n\n{report.script_section(script, paper)}")
    choice = ""
    while choice not in ("a", "b"):
        choice = input("\nWhich draft is better, A or B? ").strip().lower()
    winner, script, _ = drafts["ab".index(choice)]
    loser = drafts["ba".index(choice)][0]
    say(f"You picked {winner} over {loser}.")
    with (output / "comparisons.jsonl").open("a", encoding="utf-8") as log:
        record = {
            "at": datetime.now().isoformat(timespec="seconds"),
            "paper": paper.id,
            "winner": winner,
            "loser": loser,
        }
        log.write(json.dumps(record) + "\n")
    return script, winner, [usage for _, _, usage in drafts]


def run_script(args: argparse.Namespace) -> None:
    if OWNER.sample:
        raise ModelError("This command needs an AI key. Add ANTHROPIC_API_KEY to the .env file.")
    models = [args.model] + ([args.compare] if args.compare else [])
    if args.compare == args.model:
        raise ModelError("Choose two different models to compare.")
    if any(m.startswith("gemini-") for m in models):
        say("Note: on Gemini's free tier, Google may use the paper and your sample scripts to improve its products.")
    args.output.mkdir(parents=True, exist_ok=True)

    say("Getting the paper...")
    paper = read_pdf(args.pdf) if args.pdf else fetch_arxiv(args.paper)

    say("Writing the brief...")
    brief_model = args.brief_model or ("gemini-3.5-flash-lite" if OWNER.get("gemini") else "claude-haiku-5-5")
    brief, usage = generate(OWNER, "Brief", brief_model, prompts.brief_system(), prompts.brief_prompt(paper), Brief)
    usages = [usage]

    if args.compare:
        script, script_model, more = compare(paper, models, args.output)
        usages += more
    else:
        say("Writing the script...")
        script_model = args.model
        script, usage = write_script(paper, script_model)
        usages.append(usage)

    review = None
    if not args.no_review:
        say("Reviewing the script...")
        try:
            review, usage = generate(
                OWNER, "Review", REVIEW_MODEL, prompts.REVIEW_SYSTEM, prompts.review_prompt(paper, script), Review
            )
            usages.append(usage)
        except ModelError as error:
            # The script is already paid for, so keep it.
            say(f"The review failed, so check the script yourself. {error}")

    sections = [
        f"# {paper.title}\n\n{paper.url}",
        f"## Brief\n\n{brief.brief}",
        f"## Script\n\n{report.script_section(script, paper)}",
        f"## Review\n\n{report.review_section(review) if review else 'Not reviewed.'}",
        f"## Captions\n\n{report.captions_section(script)}",
        f"## Cost\n\n{report.cost_section(usages)}",
    ]
    text = "\n\n".join(sections) + "\n"
    name = f"{paper.id.replace('/', '-')}-{datetime.now():%Y%m%d-%H%M%S}"
    (args.output / f"{name}.md").write_text(text, encoding="utf-8")
    data = {
        "paper": {"id": paper.id, "title": paper.title, "authors": paper.authors, "url": paper.url},
        "brief": brief.brief,
        "script_model": script_model,
        "script": script.model_dump(),
        "review": review.model_dump() if review else None,
        "usage": [{**vars(u), "cost": u.cost} for u in usages],
    }
    (args.output / f"{name}.json").write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    print(text)
    say(f"Saved to {args.output / name}.md")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="terry")
    commands = parser.add_subparsers(required=True)
    script = commands.add_parser("script", help="turn one paper into a one-minute script")
    source = script.add_mutually_exclusive_group(required=True)
    source.add_argument("paper", nargs="?", help="arXiv ID or link")
    source.add_argument("--pdf", type=Path, help="use a PDF on this computer instead")
    script.add_argument("--model", default=SCRIPT_MODEL, help="model that writes the script (default: %(default)s)")
    script.add_argument("--compare", metavar="MODEL", help="also write a draft with this model and pick blind")
    script.add_argument("--brief-model", help="default: Gemini Flash-Lite with a Gemini key, else Claude Haiku")
    script.add_argument("--no-review", action="store_true", help="skip the second AI check")
    script.add_argument("--output", type=Path, default=Path("output"), help="folder for results (default: %(default)s)")
    script.set_defaults(run=run_script)
    return parser


def main() -> None:
    args = build_parser().parse_args()
    try:
        args.run(args)
    except (PaperError, ModelError) as error:
        sys.exit(f"Error: {error}")
    except (KeyboardInterrupt, EOFError):
        sys.exit("Stopped.")
