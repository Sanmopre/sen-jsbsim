#!/bin/sh
# Downloads the sen release that this repository is built for into .sen/ (Linux, x86-64).
set -eu
version=0.7.2
name=sen-$version-x86_64-linux-gnu-12.3.0-release
sum=a19aef7ebf4e0791d2e1e3a289d7bb85d428cfda64cc4df8a4698140457a8a28
cd "$(dirname "$0")/.."
[ -d ".sen/$name" ] && exit 0
mkdir -p .sen
curl -fL --retry 3 -o .sen/sen.tar.gz "https://github.com/airbus/sen/releases/download/$version/$name.tar.gz"
echo "$sum  .sen/sen.tar.gz" | sha256sum -c -
tar xzf .sen/sen.tar.gz -C .sen
rm .sen/sen.tar.gz
echo "sen is in .sen/$name"
