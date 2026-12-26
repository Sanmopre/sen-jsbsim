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
case $(uname -s) in
  MINGW* | MSYS*) tar="$SYSTEMROOT/System32/tar.exe" ;; # Git Bash has no bzip2
  *) tar=tar ;;
esac
"$tar" -xf .speech/new/speech.tar.bz2 -C .speech/new
mv ".speech/new/$name"/*.onnx .speech/
mv ".speech/new/$name/tokens.txt" .speech/ # last, as it tells that all is there
rm -r .speech/new
echo "the model is in .speech"
