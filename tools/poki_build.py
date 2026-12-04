"""Make the build that is uploaded to Poki.

    python tools/poki_build.py

It writes build/poki/ (the folder to upload) and build/angel-ascent-poki.zip (the same, zipped).
See tools/release.py for what a release build leaves out.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from release import build

build('poki', '<script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>', 'game-cdn.poki.com')
