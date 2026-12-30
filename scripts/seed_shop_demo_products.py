import argparse
import hashlib
import html
import time
import urllib.parse

import agent


DEMO_PRODUCTS = (
    {
        "key": "zudio-buldhana",
        "username": "zudio_buldhana",
        "seller_name": "Zudio Buldhana",
        "title": "Everyday Cotton Shirt",
        "price_paise": 89900,
        "category": "Fashion",
        "market_tier": "local",
        "description": "Sample fashion listing for the Buldhana local-market preview.",
        "pickup_address": "Near Buldhana Bus Stand, Chikhali Road",
        "color": "#784a69",
        "accent": "#f0a8c5",
    },
    {
        "key": "jalan-computers",
        "username": "jalan_computers",
        "seller_name": "Jalan Computers",
        "title": "Wireless Keyboard & Mouse",
        "price_paise": 129900,
        "category": "Electronics",
        "market_tier": "local",
        "description": "Sample electronics listing for the Buldhana local-market preview.",
        "pickup_address": "Market Yard Road, Buldhana",
        "color": "#355b73",
        "accent": "#8bd4e8",
    },
    {
        "key": "buldhana-resale-hub",
        "username": "buldhana_resale_hub",
        "seller_name": "Buldhana Resale Hub",
        "title": "Pre-loved Study Table",
        "price_paise": 180000,
        "category": "Second-Hand",
        "market_tier": "local",
        "description": "Sample second-hand listing for the Buldhana local-market preview.",
        "pickup_address": "Sangam Chowk, Buldhana",
        "color": "#58636e",
        "accent": "#b7d2a3",
    },
    {
        "key": "vortex-luxury-flagship",
        "username": "vortex_luxury",
        "seller_name": "VORTEX Luxury & Flagship",
        "title": "Flagship Wireless Headphones",
        "price_paise": 899900,
        "category": "Electronics",
        "market_tier": "premium",
        "description": "Sample premium electronics listing for the Buldhana preview.",
        "pickup_address": "Rajendra Nagar, Buldhana",
        "color": "#293651",
        "accent": "#d8bd8a",
    },
    {
        "key": "aura-designer-studio",
        "username": "aura_designer",
        "seller_name": "Aura Designer Studio",
        "title": "Handcrafted Occasion Kurta",
        "price_paise": 429900,
        "category": "Fashion",
        "market_tier": "premium",
        "description": "Sample premium fashion listing for the Buldhana preview.",
        "pickup_address": "Near Main Market, Buldhana",
        "color": "#67445e",
        "accent": "#e8bdcc",
    },
)


def product_id(product):
    digest = hashlib.sha256(f"vortex-shop-demo:{product['key']}".encode("utf-8")).hexdigest()
    return f"shop-{digest[:32]}"


def placeholder_image(product):
    title = html.escape(product["title"])
    category = html.escape(product["category"])
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">'
        f'<rect width="800" height="600" rx="36" fill="{product["color"]}"/>'
        f'<circle cx="400" cy="250" r="118" fill="{product["accent"]}" opacity=".92"/>'
        '<path d="M340 270h120l-12 75h-96z" fill="#17212b" opacity=".8"/>'
        '<path d="M365 265v-30a35 35 0 0 1 70 0v30" fill="none" stroke="#17212b" stroke-width="14"/>'
        f'<text x="400" y="455" fill="#fff" font-family="Arial,sans-serif" font-size="32" '
        f'text-anchor="middle">{title}</text>'
        f'<text x="400" y="510" fill="{product["accent"]}" font-family="Arial,sans-serif" '
        f'font-size="22" text-anchor="middle">{category} · DEMO</text>'
        "</svg>"
    )
    return "data:image/svg+xml;charset=utf-8," + urllib.parse.quote(svg, safe="")


def seed_demo_products():
    config = agent.AadiHandler.shop_config()
    if config["city"].casefold() != "buldhana" or config["pinCode"] != "443001":
        raise ValueError("Demo listings can only be seeded for Buldhana, PIN 443001.")

    inserted = 0
    with agent.connect_database() as connection:
        for index, product in enumerate(DEMO_PRODUCTS):
            cursor = connection.execute(
                """
                INSERT OR IGNORE INTO shop_products (
                    id, seller_uid, seller_username, seller_name, title, price_paise,
                    category, market_tier, description, image_data, pickup_address, pickup_pin,
                    seller_phone, city, created_at, active, is_demo
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)
                """,
                (
                    product_id(product),
                    f"demo-shop-{product['key']}",
                    product["username"],
                    product["seller_name"],
                    product["title"],
                    product["price_paise"],
                    product["category"],
                    product["market_tier"],
                    product["description"],
                    placeholder_image(product),
                    product["pickup_address"],
                    config["pinCode"],
                    "0000000000",
                    config["city"],
                    int(time.time() * 1000) + index,
                ),
            )
            inserted += max(cursor.rowcount, 0)
    return inserted


def clear_demo_products():
    ids = [product_id(product) for product in DEMO_PRODUCTS]
    placeholders = ",".join("?" for _ in ids)
    with agent.connect_database() as connection:
        connection.execute(
            f"DELETE FROM shop_orders WHERE product_id IN ({placeholders})",
            ids,
        )
        cursor = connection.execute(
            f"DELETE FROM shop_products WHERE id IN ({placeholders}) AND is_demo = 1",
            ids,
        )
        return max(cursor.rowcount, 0)


def main():
    parser = argparse.ArgumentParser(description="Seed or clear local Buldhana V-Shop demo listings.")
    parser.add_argument(
        "--clear",
        action="store_true",
        help="Delete only these demo listings and their test orders.",
    )
    args = parser.parse_args()

    agent.load_local_env()
    agent.initialize_database()
    try:
        count = clear_demo_products() if args.clear else seed_demo_products()
    except ValueError as error:
        parser.error(str(error))
    action = "Cleared" if args.clear else "Seeded"
    print(f"{action} {count} V-Shop demo product(s).")
    if not args.clear:
        print("Run this script with --clear to remove these products and their test orders.")


if __name__ == "__main__":
    main()
