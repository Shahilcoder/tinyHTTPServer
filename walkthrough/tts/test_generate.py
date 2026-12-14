"""Run: python3 tts/test_generate.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from generate import parse_script  # noqa: E402


def raises(text):
    try:
        parse_script(text)
    except ValueError:
        return True
    return False


assert parse_script("[a]\nHello\nthere\n\n[b]\nBye") == [("a", "Hello there"), ("b", "Bye")]
assert parse_script("\n[intro_1]\n  One.  \n") == [("intro_1", "One.")]
assert raises("stray text\n[a]\nHi"), "text before first id"
assert raises("[a]\nHi\n[a]\nAgain"), "duplicate id"
assert raises("[a]\n\n[b]\nHi"), "empty segment"
assert raises(""), "no segments"
print("test_generate: all passed")
