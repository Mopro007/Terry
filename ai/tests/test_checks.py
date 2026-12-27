from terry_ai.checks import check_claims, unsourced_numbers
from terry_ai.schemas import Claim


def test_quotes_match_across_line_breaks_and_hyphenation(script, paper):
    assert [c.problem for c in check_claims(script, paper.text)] == [None, None]


def test_changed_number_is_caught(script, paper):
    script.claims[0].quote = "used 93 times less energy than the baseline"
    assert "not in the paper" in check_claims(script, paper.text)[0].problem


def test_short_quote_and_missing_sentence_are_caught(script, paper):
    script.claims = [
        Claim(sentence=script.hook, quote="less energy"),
        Claim(sentence="It beats every brain.", quote="used 43 times less energy than the baseline"),
    ]
    problems = [c.problem for c in check_claims(script, paper.text)]
    assert "too short" in problems[0]
    assert "not in the script" in problems[1]


def test_number_without_a_claim_is_caught(script):
    script.body += " It won 9 awards."
    assert unsourced_numbers(script) == ["It won 9 awards."]
