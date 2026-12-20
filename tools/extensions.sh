#!/bin/bash
# Sourced by the other tools: lists the extension folders of the repository and reads their identifier from conf.yml.
# shellcheck disable=SC2034  # ROOT and EXTENSIONS are used by the scripts that source this file
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXTENSIONS=(command-history)

identifier_of() {
    sed -nE "s/^\s*identifier: [\"']([^\"']+)[\"']/\1/p" "$ROOT/$1/conf.yml"
}

blueprint_target() {
    sed -nE "s/^\s*target: [\"']([^\"']+)[\"']/\1/p" "$ROOT/$1/conf.yml"
}
