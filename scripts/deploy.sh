#!/usr/bin/env bash
# 로컬 빌드 → dist를 gh-pages 브랜치로 강제 푸시 (GitHub Pages 소스 = gh-pages / root)
set -euo pipefail
cd "$(dirname "$0")/.."
REMOTE=$(git remote get-url origin)
pnpm -s build
touch dist/.nojekyll
cd dist
rm -rf .git
git init -q -b gh-pages
git -c user.name="$(git -C .. config user.name)" -c user.email="$(git -C .. config user.email)" add -A
git -c user.name="$(git -C .. config user.name)" -c user.email="$(git -C .. config user.email)" commit -q -m "deploy $(date +%Y-%m-%d_%H:%M) from $(git -C .. rev-parse --short HEAD)"
git push -q -f "$REMOTE" gh-pages
rm -rf .git
echo "deployed: https://dave-nykim.github.io/baysoball/"
