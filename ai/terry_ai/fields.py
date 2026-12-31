"""Sets up a field that someone described in their own words: where to look, what to look for, and its parts."""

import re

from . import prompts
from .jobs import generate_cheap
from .keys import Keys
from .providers import ModelError, Usage
from .schemas import FieldPlan


def _split(text: str) -> list[str]:
    return [item.strip() for item in text.split(",")]


ARXIV = _split(
    "astro-ph.CO, astro-ph.EP, astro-ph.GA, astro-ph.HE, astro-ph.IM, astro-ph.SR, cond-mat.mes-hall, "
    "cond-mat.mtrl-sci, cond-mat.quant-gas, cond-mat.soft, cond-mat.stat-mech, cond-mat.str-el, cond-mat.supr-con, "
    "cs.AI, cs.AR, cs.CL, cs.CR, cs.CV, cs.CY, cs.DB, cs.DC, cs.DL, cs.DS, cs.GR, cs.GT, cs.HC, cs.IR, cs.LG, cs.MA, "
    "cs.MM, cs.NE, cs.NI, cs.PL, cs.RO, cs.SD, cs.SE, cs.SI, econ.EM, econ.GN, econ.TH, eess.AS, eess.IV, eess.SP, "
    "eess.SY, gr-qc, hep-ex, hep-ph, hep-th, math.HO, math.OC, math.PR, math.ST, nlin.CD, nucl-ex, physics.acc-ph, "
    "physics.ao-ph, physics.app-ph, physics.atom-ph, physics.bio-ph, physics.chem-ph, physics.ed-ph, physics.flu-dyn, "
    "physics.geo-ph, physics.hist-ph, physics.ins-det, physics.med-ph, physics.optics, physics.plasm-ph, "
    "physics.pop-ph, physics.soc-ph, physics.space-ph, q-bio.BM, q-bio.CB, q-bio.GN, q-bio.NC, q-bio.PE, q-bio.QM, "
    "q-bio.TO, q-fin.EC, q-fin.GN, q-fin.PM, q-fin.RM, q-fin.ST, q-fin.TR, quant-ph, stat.AP, stat.ME, stat.ML"
)
BIORXIV = _split(
    "animal behavior and cognition, biochemistry, bioengineering, bioinformatics, biophysics, cancer biology, "
    "cell biology, developmental biology, ecology, evolutionary biology, genetics, genomics, immunology, "
    "microbiology, molecular biology, neuroscience, paleontology, pathology, pharmacology and toxicology, "
    "physiology, plant biology, scientific communication and education, synthetic biology, systems biology, zoology"
)
MEDRXIV = _split(
    "addiction medicine, allergy and immunology, anesthesia, cardiovascular medicine, dentistry and oral medicine, "
    "dermatology, emergency medicine, endocrinology, epidemiology, gastroenterology, genetic and genomic medicine, "
    "geriatric medicine, health economics, health informatics, health policy, hematology, hiv aids, "
    "infectious diseases, intensive care and critical care medicine, medical education, medical ethics, nephrology, "
    "neurology, nursing, nutrition, obstetrics and gynecology, occupational and environmental health, oncology, "
    "ophthalmology, orthopedics, otolaryngology, pain medicine, palliative medicine, pediatrics, "
    "primary care research, psychiatry and clinical psychology, public and global health, "
    "radiology and imaging, rehabilitation medicine and physical therapy, respiratory medicine, rheumatology, "
    "sexual and reproductive health, sports medicine, surgery, toxicology, transplantation, urology"
)
MAX_ALL, MAX_MATCHING, MAX_PREPRINT = 3, 10, 5  # each category costs time in every run
MAX_KEYWORDS, MAX_TOPICS, PARTS = 25, 32, 3
UNCLEAR = "Terry could not find a research field in that. Name the subject and give one or two examples."


def _known(chosen: list[str], allowed: list[str], limit: int) -> list[str]:
    """Only categories that exist, in the spelling of the source."""
    by_name = {name.lower(): name for name in allowed}
    found = [by_name.get(c.strip().lower().replace("_", " ")) for c in chosen]
    return list(dict.fromkeys(name for name in found if name))[:limit]


def _texts(items: list[str], limit: int, longest: int = 60) -> list[str]:
    return list(dict.fromkeys(t for item in items if (t := " ".join(item.split())) and len(t) <= longest))[:limit]


def _part_id(name: str, number: int) -> str:
    return f"{number}-{re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')}".rstrip("-")


def plan(keys: Keys, description: str, model: str) -> tuple[dict, list[Usage]]:
    if keys.sample:
        raise ModelError("Setting up a field in your own words needs an AI key. The ready fields work without one.")
    result, usage = generate_cheap(
        keys,
        "Set up field",
        model,
        prompts.field_system(ARXIV, BIORXIV, MEDRXIV),
        prompts.field_prompt(description),
        FieldPlan,
    )
    keywords = _texts(result.keywords, MAX_KEYWORDS)
    if not result.understood or not keywords or not result.parts:
        raise ModelError(UNCLEAR)
    inside = _known(result.arxiv_all, ARXIV, MAX_ALL)
    matching = [c for c in _known(result.arxiv_matching, ARXIV, MAX_MATCHING) if c not in inside]
    return {
        "name": result.name.strip()[:60],
        "scope": result.scope.strip().rstrip(".")[:120],
        "thin": result.thin,
        "keywords": keywords,
        "arxiv": {"all": inside, "matching": matching},
        "biorxiv": _known(result.biorxiv, BIORXIV, MAX_PREPRINT),
        "medrxiv": _known(result.medrxiv, MEDRXIV, MAX_PREPRINT),
        "areas": [
            {"id": _part_id(p.name, i), "name": p.name.strip()[:40], "about": p.about.strip().rstrip(".")}
            for i, p in enumerate(result.parts[:PARTS], 1)
        ],
        "topics": _texts(result.topics, MAX_TOPICS, 40),
    }, [usage]
