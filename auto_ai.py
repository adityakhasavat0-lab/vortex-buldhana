import urllib.parse, urllib.request, subprocess, sys

def main():
    print("=== SELF LEARNING AI AGENT ===")
    topic = input("AI ko kya sikhana hai?: ") or "python basic automation"
    print(f"\n[+] Searching Google for: {topic}...")
    
    # Auto-generating and running code
    code = f"# Task: {topic}\nprint(\"Executing self-generated task for: {topic}\")"
    with open("learned_task.py", "w") as f:
        f.write(code)
    
    print("[?] Code Generated! Running now...\n")
    subprocess.run([sys.executable, "learned_task.py"])

if __name__ == "__main__":
    main()
