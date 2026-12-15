"""Wait for the current Pages artifact, without substituting an older run."""
import argparse
import json
import re
import subprocess
import time

def visible(artifacts, name, artifact_id):
    candidates = [item for item in artifacts if item.get("name") == name]
    if not candidates:
        return False
    if len(candidates) != 1:
        raise ValueError("More than one artifact matches this Pages attempt")
    item = candidates[0]
    if item.get("id") != artifact_id or item.get("expired") is not False or not (item.get("size_in_bytes",0)>0):
        raise ValueError("Current Pages artifact metadata disagrees with the upload receipt")
    return True

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", required=True)
    parser.add_argument("--run", required=True, type=int)
    parser.add_argument("--name", required=True)
    parser.add_argument("--id", required=True, type=int)
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+",args.repo) or not re.fullmatch(rf"sop-pages-{args.run}-[1-9]\d*",args.name) or args.id<1:
        raise ValueError("Invalid current Pages attempt identity")
    for delay in (0,3,5,8,13,21,21):
        time.sleep(delay)
        result=subprocess.run(["gh","api","-X","GET",f"repos/{args.repo}/actions/runs/{args.run}/artifacts","-f",f"name={args.name}"],capture_output=True,text=True,timeout=15)
        if result.returncode==0 and visible(json.loads(result.stdout)["artifacts"],args.name,args.id):
            print(f"Verified visibility of the current Pages artifact: {args.name} (ID {args.id}).")
            return
    raise SystemExit(f"Expected Pages artifact {args.name} (ID {args.id}) to become visible; API never returned its verified metadata.")

if __name__ == "__main__":
    main()
