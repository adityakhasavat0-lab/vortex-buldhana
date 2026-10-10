"""Generate clearly marked synthetic profiles for the Vortex demo inspector."""

import argparse
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT = ROOT / "data" / "demo-users.json"
FIRST_NAMES = (
    "Aarav", "Aadhya", "Aarohi", "Aditi", "Aditya", "Akash", "Amit", "Ananya",
    "Anika", "Anil", "Anjali", "Arjun", "Aryan", "Avni", "Ayush", "Deepak",
    "Diya", "Divya", "Gaurav", "Isha", "Ishaan", "Kabir", "Kavya", "Kiran",
    "Krishna", "Lakshmi", "Manish", "Meera", "Mohit", "Neha", "Nikhil", "Nisha",
    "Om", "Pooja", "Pranav", "Priya", "Rahul", "Raj", "Riya", "Rohan", "Rohit",
    "Saanvi", "Sahil", "Sakshi", "Sameer", "Sanjay", "Shreya", "Sneha", "Suresh",
    "Tanvi", "Varun", "Vikram", "Yash", "Zoya"
)
MIDDLE_NAMES = (
    "Aarav", "Aarya", "Aditya", "Anand", "Anil", "Arun", "Dev", "Ishaan",
    "Jay", "Kiran", "Krishna", "Kumar", "Mohan", "Neel", "Om", "Prakash",
    "Raj", "Ravi", "Rohan", "Sai", "Shankar", "Tej", "Vijay", "Vikram"
)
LAST_NAMES = (
    "Agarwal", "Bansal", "Chatterjee", "Desai", "Gupta", "Iyer", "Jain", "Joshi",
    "Kapoor", "Kaur", "Khan", "Kulkarni", "Malhotra", "Mehta", "Mishra", "Nair",
    "Patel", "Pillai", "Rao", "Reddy", "Saxena", "Shah", "Sharma", "Shetty",
    "Singh", "Srinivasan", "Verma", "Yadav"
)


def generate_profiles(count=20_000):
    """Return a deterministic, unique, explicitly simulated profile catalog."""
    if isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= 100_000:
        raise ValueError("Profile count must be an integer from 1 to 100000.")

    profiles = []
    for index in range(count):
        first = FIRST_NAMES[index % len(FIRST_NAMES)]
        last = LAST_NAMES[(index // len(FIRST_NAMES)) % len(LAST_NAMES)]
        middle = MIDDLE_NAMES[
            (index // (len(FIRST_NAMES) * len(LAST_NAMES))) % len(MIDDLE_NAMES)
        ]
        full_name = f"{first} {middle} {last}"
        username = f"{first}_{last}_{index + 1:05d}".lower()
        profiles.append({
            "id": f"demo-in-{index + 1:05d}",
            "username": username,
            "fullName": full_name,
            "avatarUrl": f"/api/demo-users/avatar/{index + 1}.svg",
            "followers": 10_000,
            "following": 300,
            "is_simulated": True
        })
    return profiles


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, default=20_000)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    arguments = parser.parse_args()
    profiles = generate_profiles(arguments.count)
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = arguments.output.with_name(f"{arguments.output.name}.tmp")
    temporary_path.write_text(
        json.dumps(profiles, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8"
    )
    temporary_path.replace(arguments.output)
    print(f"Generated {len(profiles):,} simulated demo profiles at {arguments.output}.")


if __name__ == "__main__":
    main()
