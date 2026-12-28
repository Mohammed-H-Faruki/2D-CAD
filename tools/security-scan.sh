#!/bin/sh
# Run before every push: looks for secrets, keys and machine-specific details
# in the files that would go up and in the whole history. Exit 1 on a hit.
cd "$(dirname "$0")/.." || exit 2
hit=0
pat='(ghp_|gho_|github_pat_|AKIA[0-9A-Z]{12}|BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY|sk-[A-Za-z0-9]{24}|xox[bap]-|AIza[0-9A-Za-z_-]{30})'
if git grep -n -I -E "$pat" -- . ':!tools/security-scan.sh' ':!.gitignore' ; then hit=1; fi
if git log --all -p | grep -I -E "^\+.*$pat" | grep -v '^+pat=' ; then hit=1; fi
if git grep -n -I -E '/home/[a-z]+/|/mnt/|\.env$' -- . ':!tools/security-scan.sh' ':!.gitignore' ; then hit=1; fi
for f in .env .env.local id_rsa id_ed25519 credentials.json; do
  git ls-files --error-unmatch "$f" >/dev/null 2>&1 && { echo "tracked secret-like file: $f"; hit=1; }
done
[ $hit = 0 ] && echo "security scan: clean"
exit $hit
