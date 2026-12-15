#!/bin/sh
set -eu

pattern='sk-ant-|sk-[A-Za-z0-9]{20,}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|AIza[0-9A-Za-z_-]{20}|mongodb(\+srv)?://[^ :/]+:[^ @]{6,}@|ghp_[A-Za-z0-9]{20,}|xox[bp]-|"private_key"'
git ls-files --cached --others --exclude-standard | while IFS= read -r file; do
    [ -f "$file" ] || continue
    [ "$file" = scripts/secret-scan.sh ] && continue
    if /usr/bin/grep -I -E -n "$pattern" "$file"; then
        echo "Potential secret found in $file" >&2
        exit 1
    fi
    case "$file" in
        .env|.env.*) [ "$file" = '.env.example' ] || { echo "Forbidden environment file: $file" >&2; exit 1; } ;;
    esac
done
