"""Content-bound review packets. Human judgments never come from the model under test."""

import hashlib
import json
import re
from collections import Counter

CORE = ("summary", "decisions", "actions")


def digest(value):
    data = json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    return hashlib.sha256(data.encode()).hexdigest()


def required_string(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Expected a non-empty string")
    return value


def keyed(rows, key):
    if not isinstance(rows, list):
        raise TypeError("Expected a list of annotations")
    result = {}
    for row in rows:
        if not isinstance(row, dict):
            raise TypeError("Expected an annotation object")
        label = required_string(row.get(key))
        if label in result:
            raise ValueError(f"Duplicate {key} in annotations")
        result[label] = row
    return result


def note_items(notes):
    sections = {key: notes.get(key, []) for key in CORE}
    for key, section in keyed(notes.get("sections", []), "id").items():
        if key in (*CORE, "sections"):
            raise ValueError("Duplicate notes section")
        sections[key] = section["items"]
    for key, entries in sections.items():
        if not isinstance(entries, list):
            raise TypeError("Expected a list of notes")
        for index, item in enumerate(entries):
            if not isinstance(item, dict):
                raise TypeError("Expected a note item")
            required_string(item.get("text"))
            if item.get("origin", "ai") not in ("ai", "user"):
                raise ValueError("Unknown note origin")
            if not isinstance(item.get("sources", []), list):
                raise TypeError("Expected list of source IDs")
            for source in item.get("sources", []):
                required_string(source)
            fields = ["text"]
            for name in ("owner", "due"):
                if item.get(name) is not None:
                    required_string(item[name])
                    fields.append(name)
            yield key, index, item, fields


def review_template(reference, notes):
    claims = []
    for section, index, item, fields in note_items(notes):
        claims.append(
            {
                "id": digest([section, index, item]),
                "section": section,
                "index": index,
                "judgments": {name: None for name in fields},
            }
        )
    facts = keyed(reference.get("facts", []), "id")
    for fact in facts.values():
        required_string(fact.get("text"))
        if type(fact.get("critical")) is not bool:
            raise ValueError("Gold facts require an explicit critical flag")
    return {
        "reference_sha256": digest(reference),
        "notes_sha256": digest(notes),
        "claims": claims,
        "facts": [{"id": key, "status": None, "claim_ids": []} for key in facts],
    }


def score_notes(reference, notes, review=None):
    sources = keyed(reference.get("segments", []), "id")
    private_notes = reference.get("private_notes", [])
    if not isinstance(private_notes, list):
        raise TypeError("Expected a list of private notes")
    private = {required_string(x) for x in private_notes}
    template = review_template(reference, notes)
    invalid = unverified_user = script = leaked = 0
    for _, _, item, fields in note_items(notes):
        ids = item.get("sources", [])
        user = item.get("origin") == "user"
        unverified_user += user and item["text"] not in private
        leaked += not user and any(point in item[field] for field in fields for point in private)
        invalid += (
            (not ids and not user)
            or len(ids) != len(set(ids))
            or any(s not in sources or sources[s].get("private") for s in ids)
        )
        script += any(re.search("[\u0900-\u097f]", item[name]) is not None for name in fields)
    result = {
        "items": len(template["claims"]),
        "invalid_source_references": invalid,
        "unverified_user_items": unverified_user,
        "possible_private_reuse": leaked,
        "devanagari_items": script,
        "human_supported_fraction": None,
        "factuality_reviewed": False,
        "gold_facts": len(template["facts"]),
        "critical_omissions": None,
        "review_checks_passed": False,
    }
    if review is None:
        return result
    if not isinstance(review, dict) or not template["claims"]:
        raise ValueError("Human review requires nonempty content-bound judgments")
    for key in ("reference_sha256", "notes_sha256"):
        if review.get(key) != template[key]:
            raise ValueError("Stale human review")
    claims = keyed(review.get("claims"), "id")
    facts = keyed(review.get("facts"), "id")
    if set(claims) != {c["id"] for c in template["claims"]} or set(facts) != {
        f["id"] for f in template["facts"]
    }:
        raise ValueError("Human review must cover every claim and fact exactly once")
    supported = set()
    judgments = Counter()
    for expected in template["claims"]:
        claim = claims[expected["id"]]
        fields = claim.get("judgments")
        if (
            claim.get("section") != expected["section"]
            or claim.get("index") != expected["index"]
            or not isinstance(fields, dict)
            or fields.keys() != expected["judgments"].keys()
            or any(
                v not in ("supported", "unsupported", "contradicted", "abstained")
                for v in fields.values()
            )
        ):
            raise ValueError("Review each claim, owner and due date")
        judgments.update(fields.values())
        if set(fields.values()) == {"supported"}:
            supported.add(claim["id"])
    coverage = Counter()
    missed = 0
    for gold in reference.get("facts", []):
        row = facts[gold["id"]]
        status, links = row.get("status"), row.get("claim_ids")
        if (
            status not in ("covered", "contradicted", "omitted", "abstained")
            or not isinstance(links, list)
            or any(not isinstance(k, str) for k in links)
            or len(links) != len(set(links))
            or set(links) - claims.keys()
            or (status in ("covered", "contradicted")) != bool(links)
            or status == "covered"
            and set(links) - supported
            or status == "contradicted"
            and not any("contradicted" in claims[k]["judgments"].values() for k in links)
        ):
            raise ValueError("Gold fact status inconsistent with reviewed claims")
        coverage[status] += 1
        missed += gold["critical"] and status != "covered"
    result.update(
        human_supported_fraction=len(supported) / len(claims),
        factuality_reviewed=True,
        review_sha256=digest(review),
        field_judgments=dict(judgments),
        fact_counts=dict(coverage),
        critical_omissions=missed,
        fact_recall=coverage["covered"] / len(facts) if facts else None,
        review_checks_passed=bool(facts)
        and len(supported) == len(claims)
        and not (
            invalid
            or leaked
            or unverified_user
            or script
            or missed
            or coverage["abstained"]
            or coverage["contradicted"]
        ),
    )
    return result
