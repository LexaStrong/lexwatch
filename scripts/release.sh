#!/usr/bin/env bash
set -euo pipefail

# Helper script for cutting and publishing Lexwatch releases using the GitHub CLI (gh).
# Usage:
#   ./scripts/release.sh <version> [--prerelease] [--draft] [--notes "..."] [--upload-dir path]

usage() {
  cat <<'EOF'
Usage: ./scripts/release.sh <version> [options]

Options:
  --prerelease         Mark the GitHub release as a pre-release
  --draft              Create the GitHub release as a draft
  --notes TEXT         Custom release notes (otherwise auto-generated)
  --upload-dir DIR     Create release directly via gh and upload files from DIR
                       instead of only pushing the tag to trigger GitHub Actions
  -h, --help           Show this help message
EOF
}

if [ $# -lt 1 ]; then
  usage
  exit 1
fi

RAW_VERSION="$1"
shift

VERSION="${RAW_VERSION#v}"
TAG="v${VERSION}"
PRERELEASE=false
DRAFT=false
NOTES=""
UPLOAD_DIR=""

while [ $# -gt 0 ]; do
  case "$1" in
    --prerelease)
      PRERELEASE=true
      shift
      ;;
    --draft)
      DRAFT=true
      shift
      ;;
    --notes)
      NOTES="$2"
      shift 2
      ;;
    --upload-dir)
      UPLOAD_DIR="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 1
      ;;
  esac
done

command -v gh >/dev/null 2>&1 || { echo "Error: gh CLI is required." >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "Error: git is required." >&2; exit 1; }

gh auth status >/dev/null 2>&1 || {
  echo "Error: gh is not authenticated. Run 'gh auth login' first." >&2
  exit 1
}

if git rev-parse -q --verify "refs/tags/${TAG}" >/dev/null; then
  echo "Tag ${TAG} already exists locally."
else
  git tag -a "${TAG}" -m "Lexwatch ${TAG}"
  echo "Created tag ${TAG}."
fi

git push origin "${TAG}"
echo "Pushed tag ${TAG} to origin."

if [ -n "${UPLOAD_DIR}" ]; then
  if [ ! -d "${UPLOAD_DIR}" ]; then
    echo "Error: upload directory '${UPLOAD_DIR}' does not exist." >&2
    exit 1
  fi
  ARGS=("${TAG}" "${UPLOAD_DIR}"/* --title "Lexwatch ${TAG}")
  [ "${PRERELEASE}" = "true" ] && ARGS+=(--prerelease)
  [ "${DRAFT}" = "true" ] && ARGS+=(--draft)
  if [ -n "${NOTES}" ]; then
    ARGS+=(--notes "${NOTES}")
  else
    ARGS+=(--generate-notes)
  fi
  gh release create "${ARGS[@]}"
  echo "Published GitHub release ${TAG} with assets from ${UPLOAD_DIR}."
else
  echo "Tag push triggers .github/workflows/release.yml to build and publish Lexwatch ${TAG}."
  echo "Check progress with: gh run list --workflow=release.yml"
fi
