#!/usr/bin/env bash
# mkcond.sh <base-commit> <cond A|B|C> <out-branch>  -> orphan single-commit branch
set -euo pipefail
base=$1; cond=$2; out=$3
repo=/home/ubuntu/repos/harness-eval-gateway
wt=/home/ubuntu/eval/wt-$out
git -C $repo worktree add -q --detach $wt $base
cd $wt
case $cond in
A) ;;
B) python3 - <<'PY'
import re
keep={"Project overview","Core concepts","Architecture","Run lifecycle (maps to product flow)","Termination semantics","Event model","Harness adapter contract","Rubric"}
t=open("AGENTS.md").read()
parts=re.split(r"(?m)^(?=## )",t)
out=[parts[0]]+[p for p in parts[1:] if p.split("\n",1)[0][3:].strip() in keep]
open("AGENTS.md","w").write("".join(out))
PY
   git rm -q -r FEATURE_MAP.md docs/*.md ;;
C) cp /home/ubuntu/eval/AGENTS.min.md AGENTS.md
   git rm -q -r FEATURE_MAP.md docs/*.md ;;
esac
git add -A
tree=$(git write-tree)
c=$(git commit-tree $tree -m "base")
git -C $repo branch -f $out $c
cd /; git -C $repo worktree remove --force $wt
echo "$out $cond $(git -C $repo show $out:AGENTS.md | wc -c)"
