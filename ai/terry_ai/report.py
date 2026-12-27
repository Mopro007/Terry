"""Turn results into readable Markdown."""

from .checks import MAX_WORDS, MIN_WORDS, check_claims, speaking_seconds, unsourced_numbers, word_count
from .papers import Paper
from .providers import Usage
from .schemas import Review, Script


def script_section(script: Script, paper: Paper) -> str:
    """Everything needed to judge a draft. Never names the model, so comparisons stay blind."""
    words = word_count(script.spoken)
    lines = [script.spoken, "", f"_{words} words, about {speaking_seconds(script.spoken)} seconds._"]
    if not MIN_WORDS <= words <= MAX_WORDS:
        lines.append(f"\n**Check the length:** the target is {MIN_WORDS} to {MAX_WORDS} words.")
    if script.pronunciations:
        lines += ["", "### How to say it", ""]
        lines += [f"- {p.word}: {p.say_it_like}" for p in script.pronunciations]

    lines += ["", "### Evidence", ""]
    if not script.claims:
        lines.append("- ❌ The script lists no claims, so nothing in it is verified.")
    for check in check_claims(script, paper.text):
        lines.append(f"- {'❌' if check.problem else '✅'} {check.sentence}")
        lines.append(f"  - Quote: “{check.quote}”")
        if check.problem:
            lines.append(f"  - **Problem: {check.problem}.**")
    lines += [f"- ❌ {s}\n  - **Problem: a number without a source.**" for s in unsourced_numbers(script)]
    return "\n".join(lines)


def captions_section(script: Script) -> str:
    c = script.captions
    return "\n\n".join(
        [
            f"### Instagram\n\n{c.instagram}\n\n{' '.join(c.instagram_hashtags)}",
            f"### YouTube Shorts\n\n**{c.youtube_title}**\n\n{c.youtube_description}\n\n{' '.join(c.youtube_hashtags)}",
            f"### LinkedIn\n\n{c.linkedin}\n\n{' '.join(c.linkedin_hashtags)}",
        ]
    )


def review_section(review: Review) -> str:
    lines = [review.verdict]
    for issue in review.issues:
        lines += ["", f"- **{issue.sentence}**", f"  - Problem: {issue.problem}", f"  - Fix: {issue.suggested_fix}"]
    return "\n".join(lines)


def cost_section(usages: list[Usage]) -> str:
    lines = ["| Job | Model | Tokens in | Tokens out | Cost |", "| --- | --- | ---: | ---: | ---: |"]
    for u in usages:
        cost = "unknown" if u.cost is None else f"${u.cost:.4f}"
        lines.append(f"| {u.job} | {u.model} | {u.input_tokens:,} | {u.output_tokens:,} | {cost} |")
    total = sum(u.cost or 0 for u in usages)
    lines += ["", f"Total: ${total:.2f} at paid prices. Gemini calls on the free tier cost nothing."]
    return "\n".join(lines)
