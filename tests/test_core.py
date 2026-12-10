import re

import pytest
from fastapi import HTTPException

from app.main import clean_topic, valid_study
from app.sources import LANG_SUFFIX


def test_clean_topic_strips_v1_prefix_and_markup():
    assert clean_topic("Teacher Approved - Water cycle") == "Water cycle"
    assert clean_topic("<b>Volcanoes</b>") == "bVolcanoes/b"
    with pytest.raises(HTTPException):
        clean_topic("x")


def test_valid_study_drops_malformed_items():
    out = valid_study({
        "terms": [{"term": "A", "meaning": "b"}, {"term": "missing meaning"}],
        "quiz": [{"q": "ok?", "options": ["a", "b", "c", "d"], "answer": 2, "why": "c"},
                 {"q": "bad", "options": ["a", "b"], "answer": 0},
                 {"q": "bad index", "options": ["a", "b", "c", "d"], "answer": 7}],
        "map": {"nodes": [{"id": "n1", "label": "Root"}, {"id": "n2", "label": "Leaf"}],
                "edges": [{"from": "n1", "to": "n2", "label": "has"}, {"from": "n1", "to": "zz"}]},
    })
    assert len(out["terms"]) == 1 and len(out["quiz"]) == 1 and len(out["map"]["edges"]) == 1


@pytest.mark.parametrize("title,code", [("Water cycle diagram-vi", "vi"), ("Diagram of the water cycle (en)", "en"), ("Water cycle", None)])
def test_language_suffix(title, code):
    m = LANG_SUFFIX.search(title)
    assert (m.group(1) if m else None) == code
