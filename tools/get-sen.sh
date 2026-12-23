#!/bin/sh
# Downloads the sen release that this repository is built for into .sen/ (x86-64; on Windows run it in Git Bash).
set -eu
version=0.7.2
case $(uname -s) in
  MINGW* | MSYS*)
    name=sen-$version-amd64-windows-msvc-19.44.35230.0-release
    type=zip
    sum=fc802aaa5c7401d265efe664b354f7b73f185a9ec4d6cfc082b30059f07ddcb5 ;;
  *)
    name=sen-$version-x86_64-linux-gnu-12.3.0-release
    type=tar.gz
    sum=bb4e2950d2f614601c48ed7ce8636459169c7535b17119c9d6aff9f11111b0b5 ;;
esac
cd "$(dirname "$0")/.."
[ -d ".sen/$name" ] && exit 0
mkdir -p .sen
curl -fL --retry 3 -o .sen/sen.$type "https://github.com/airbus/sen/releases/download/$version/$name.$type"
echo "$sum  .sen/sen.$type" | sha256sum -c -
case $type in
  zip) "$SYSTEMROOT/System32/tar.exe" -xf .sen/sen.zip -C .sen ;; # Git Bash has no unzip
  *) tar xzf .sen/sen.tar.gz -C .sen ;;
esac
rm .sen/sen.$type
echo "sen is in .sen/$name"
