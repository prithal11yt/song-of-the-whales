#!/bin/zsh
# Song of the Whales — double-click to launch locally
cd "$(dirname "$0")"
open "http://localhost:4176"
python3 -m http.server 4176
