"""Shared word-level scoring for English file replays."""

import re


def tokens(text):
    return re.findall("[a-z0-9]+", text.lower().replace("’", "").replace("'", ""))


def errors(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        new = [i]
        for j, y in enumerate(b):
            new.append(min(row[j] + (x != y), new[-1] + 1, row[j + 1] + 1))
        row = new
    return row[-1]
