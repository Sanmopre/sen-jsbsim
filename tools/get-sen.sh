#!/bin/sh
# Downloads the sen release that this repository is built for into .sen/ (Linux, x86-64).
set -eu
version=0.7.2
name=sen-$version-x86_64-linux-gnu-12.3.0-release
sum=bb4e2950d2f614601c48ed7ce8636459169c7535b17119c9d6aff9f11111b0b5
cd "$(dirname "$0")/.."
[ -d ".sen/$name" ] && exit 0
mkdir -p .sen
curl -fL --retry 3 -o .sen/sen.tar.gz "https://github.com/airbus/sen/releases/download/$version/$name.tar.gz"
echo "$sum  .sen/sen.tar.gz" | sha256sum -c -
tar xzf .sen/sen.tar.gz -C .sen
rm .sen/sen.tar.gz
echo "sen is in .sen/$name"
