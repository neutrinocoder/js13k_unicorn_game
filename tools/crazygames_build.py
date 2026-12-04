"""Make the build that is uploaded to CrazyGames.

    python tools/crazygames_build.py

It writes build/crazygames/ (the folder to upload) and build/angel-ascent-crazygames.zip (the
same, zipped). See tools/release.py for what a release build leaves out. The game finds the
CrazyGames SDK on the page and reports to it (src/host.js): gameplay start and stop, adverts at
natural breaks, saves through the Data module, the site's mute setting, and happy time when a
boss falls.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from release import build

build('crazygames', '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>', 'sdk.crazygames.com')
