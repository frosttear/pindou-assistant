#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

output=build/edgeone
mkdir -p build
scratch=$(mktemp -d build/.edgeone.XXXXXXXX)
trap 'find "$scratch" -depth -delete' EXIT
site=$scratch/site
mkdir "$site"

# Keep the same relative URLs as GitHub Pages, including models and downloads.
cp -R docs/. "$site/"
cp edgeone.json "$site/"
for file in index.html exam.html exam-poster.html downloads.html app.js exam.js \
  exam-infer.mjs native/ort.wasm.min.mjs native/ort-wasm-simd-threaded.{mjs,wasm} \
  native/ch_PP-OCRv4_{det,rec}_infer.onnx native/{print-style,question-number}-v1.onnx \
  exam-handwriting.js native/handwriting-v1.onnx.part{1,2} \
  native/{kai,print,serif}.ttf downloads/DHP-104-border.png; do
  if [[ ! -s "$site/$file" ]]; then
    printf '缺少文件或文件为空：%s\n' "$file" >&2
    exit 1
  fi
done

# Use decimal bytes for both the Git integration and direct uploads.
oversized=$(find "$site" -type f -size +24999999c -print -quit)
if [[ -n "$oversized" ]]; then
  printf '文件达到 EdgeOne 的 25 MB 上限：%s（%s 字节）\n' \
    "${oversized#"$site/"}" "$(wc -c < "$oversized")" >&2
  exit 1
fi

# Replace only the generated directory, after the new build has passed checks.
if [[ -e "$output" || -L "$output" ]]; then
  mv "$output" "$scratch/previous"
fi
mv "$site" "$output"
printf 'EdgeOne 构建完成，输出到 %s，共 %s 个文件。\n' "$output" "$(find "$output" -type f | wc -l)"
