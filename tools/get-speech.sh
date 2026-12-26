#!/bin/sh
# Downloads what the window needs to understand speech into .speech/: the model Canary 180M Flash of NVIDIA, as packed by sherpa-onnx.
set -eu
name=sherpa-onnx-nemo-canary-180m-flash-en-es-de-fr-int8
sum=7a38ed8b13f014ad632b09ff8d22e0c6f1359dd046af9235d281dfae841b9ab9
cd "$(dirname "$0")/.."
[ -f .speech/tokens.txt ] && exit 0
mkdir -p .speech/new
curl -fL --retry 3 -o .speech/new/speech.tar.bz2 "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$name.tar.bz2"
echo "$sum  .speech/new/speech.tar.bz2" | sha256sum -c -
# The tar of Windows waits forever for a bzip2 of its own, so in Git Bash this must be the tar of Git Bash, or Python.
if command -v bzip2 > /dev/null; then
  bzip2 -dc .speech/new/speech.tar.bz2 < /dev/null | tar -xf - -C .speech/new
else
  "$(command -v python3 || command -v python)" -c 'import sys, tarfile; tarfile.open(sys.argv[1]).extractall(sys.argv[2])' .speech/new/speech.tar.bz2 .speech/new
fi
mv ".speech/new/$name"/*.onnx .speech/
mv ".speech/new/$name/tokens.txt" .speech/ # last, as it tells that all is there
rm -r .speech/new
echo "the model is in .speech"
