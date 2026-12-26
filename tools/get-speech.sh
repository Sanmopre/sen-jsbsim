#!/bin/sh
# Downloads what the window needs for speech, both as packed by sherpa-onnx:
#   .speech/        to understand it, the model Canary 180M Flash of NVIDIA
#   .speech/voice/  to speak, the voices of Kokoro 82M
set -eu
cd "$(dirname "$0")/.."

# get <folder> <release> <name> <sha256> <files, the last one tells that all is there>
get() {
  folder=$1 release=$2 name=$3 sum=$4
  shift 4
  for last in "$@"; do :; done
  [ -f "$folder/$last" ] && return 0
  new=$folder/new
  mkdir -p "$new"
  curl -fL --retry 3 -o "$new/it.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/$release/$name.tar.bz2"
  echo "$sum  $new/it.tar.bz2" | sha256sum -c -
  # The tar of Windows waits forever for a bzip2 of its own, so in Git Bash this must be the tar of Git Bash, or Python.
  if command -v bzip2 > /dev/null; then
    bzip2 -dc "$new/it.tar.bz2" < /dev/null | tar -xf - -C "$new"
  else
    "$(command -v python3 || command -v python)" -c 'import sys, tarfile; tarfile.open(sys.argv[1]).extractall(sys.argv[2])' "$new/it.tar.bz2" "$new"
  fi
  for file in "$@"; do mv "$new/$name/$file" "$folder/"; done
  rm -r "$new"
}

get .speech asr-models sherpa-onnx-nemo-canary-180m-flash-en-es-de-fr-int8 \
  7a38ed8b13f014ad632b09ff8d22e0c6f1359dd046af9235d281dfae841b9ab9 encoder.int8.onnx decoder.int8.onnx tokens.txt
get .speech/voice tts-models kokoro-int8-multi-lang-v1_0 \
  72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653 model.int8.onnx voices.bin lexicon-gb-en.txt tokens.txt
echo "the models are in .speech"
