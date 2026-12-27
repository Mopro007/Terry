import pytest

from terry_ai.papers import Paper
from terry_ai.schemas import Captions, Claim, Script

PAPER_TEXT = """Spiking networks save energy. Our model used 43 times less energy than the
baseline on the same task, although we tested only small net-
works in simulation. """


@pytest.fixture
def paper():
    return Paper(
        "2401.01234", "Spikes", ["A. Author"], "We study spikes.", PAPER_TEXT, "https://arxiv.org/abs/2401.01234"
    )


@pytest.fixture
def script():
    return Script(
        hook="Forty-three times less energy.",
        body="That really surprises me. But it only ran in simulation.",
        claims=[
            Claim(sentence="Forty-three times less energy.", quote="used 43 times less energy than the baseline"),
            Claim(sentence="But it only ran in simulation.", quote="we tested only small networks in simulation"),
        ],
        pronunciations=[],
        captions=Captions(
            instagram="i",
            instagram_hashtags=["#a"],
            youtube_title="t",
            youtube_description="y",
            youtube_hashtags=["#b"],
            linkedin="l",
            linkedin_hashtags=["#c"],
        ),
    )
