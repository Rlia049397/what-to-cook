"""SQLite database schema, seeding, and query helpers."""

from __future__ import annotations

import hashlib
import os
import random
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from seed_recipes import COOKING_METHODS, CUISINE_TAXONOMY, SEED_RECIPES, SEED_USERS

DEFAULT_DB_PATH = Path(__file__).resolve().parent / "what_to_cook.db"
AVATAR_PALETTE = [
    "#E85D3F",
    "#3B7A57",
    "#D97706",
    "#4F46E5",
    "#0D9488",
    "#BE185D",
]


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def get_db_path() -> Path:
    env_path = os.environ.get("WHAT_TO_COOK_DB")
    return Path(env_path) if env_path else DEFAULT_DB_PATH


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    """Open a SQLite connection with row factory and foreign keys enabled."""
    target = db_path or get_db_path()
    conn = sqlite3.connect(target)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db(db_path: Path | None = None) -> None:
    """Create tables if missing and seed initial data when empty."""
    with get_connection(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                avatar_color TEXT NOT NULL,
                login_count INTEGER NOT NULL DEFAULT 0,
                last_login_at TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS recipes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                country_cuisine TEXT NOT NULL,
                region_cuisine TEXT NOT NULL,
                cooking_method TEXT NOT NULL,
                cook_time_minutes INTEGER NOT NULL,
                servings INTEGER NOT NULL DEFAULT 1,
                emoji TEXT NOT NULL DEFAULT '🍽️',
                summary TEXT NOT NULL DEFAULT '',
                author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS recipe_ingredients (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                amount REAL,
                amount_text TEXT NOT NULL,
                unit TEXT NOT NULL DEFAULT '',
                sort_order INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS recipe_steps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
                step_number INTEGER NOT NULL,
                instruction TEXT NOT NULL,
                duration_minutes INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS ratings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                difficulty_score INTEGER NOT NULL CHECK(difficulty_score BETWEEN 1 AND 5),
                taste_score INTEGER NOT NULL CHECK(taste_score BETWEEN 1 AND 5),
                comment TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL,
                UNIQUE(recipe_id, user_id)
            );

            CREATE TABLE IF NOT EXISTS user_seen_recipes (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
                seen_at TEXT NOT NULL,
                PRIMARY KEY (user_id, recipe_id)
            );
            """
        )

        existing_count = conn.execute("SELECT COUNT(*) FROM recipes").fetchone()[0]
        if existing_count == 0:
            _seed_database(conn)


def _pick_avatar_color(username: str) -> str:
    digest = hashlib.md5(username.encode("utf-8")).hexdigest()
    return AVATAR_PALETTE[int(digest[:8], 16) % len(AVATAR_PALETTE)]


def _format_amount(value: float | int | str) -> tuple[float | None, str]:
    if isinstance(value, (int, float)):
        text = str(int(value)) if float(value).is_integer() else str(value)
        return float(value), text
    try:
        parsed = float(value)
        text = str(int(parsed)) if parsed.is_integer() else str(parsed)
        return parsed, text
    except (TypeError, ValueError):
        return None, str(value)


def _seed_database(conn: sqlite3.Connection) -> None:
    now = _utc_now()
    user_ids: dict[str, int] = {}

    for user in SEED_USERS:
        cur = conn.execute(
            """
            INSERT INTO users (username, avatar_color, login_count, last_login_at, created_at)
            VALUES (?, ?, 1, ?, ?)
            """,
            (user["username"], user["avatar_color"], now, now),
        )
        user_ids[user["username"]] = cur.lastrowid

    for item in SEED_RECIPES:
        author_id = user_ids[item["author"]]
        cur = conn.execute(
            """
            INSERT INTO recipes (
                title, country_cuisine, region_cuisine, cooking_method,
                cook_time_minutes, servings, emoji, summary, author_id, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item["title"],
                item["country_cuisine"],
                item["region_cuisine"],
                item["cooking_method"],
                item["cook_time_minutes"],
                item["servings"],
                item["emoji"],
                item["summary"],
                author_id,
                now,
            ),
        )
        recipe_id = cur.lastrowid

        for idx, (name, amount, unit) in enumerate(item["ingredients"], start=1):
            num_val, text_val = _format_amount(amount)
            conn.execute(
                """
                INSERT INTO recipe_ingredients (recipe_id, name, amount, amount_text, unit, sort_order)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (recipe_id, name, num_val, text_val, unit, idx),
            )

        for idx, (instruction, duration) in enumerate(item["steps"], start=1):
            conn.execute(
                """
                INSERT INTO recipe_steps (recipe_id, step_number, instruction, duration_minutes)
                VALUES (?, ?, ?, ?)
                """,
                (recipe_id, idx, instruction, duration),
            )

        for rater_name, difficulty, taste, comment in item["ratings"]:
            rater_id = user_ids[rater_name]
            conn.execute(
                """
                INSERT INTO ratings (recipe_id, user_id, difficulty_score, taste_score, comment, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (recipe_id, rater_id, difficulty, taste, comment, now),
            )


def login_or_register_user(conn: sqlite3.Connection, username: str) -> dict[str, Any]:
    """Sign in an existing user or create a new one, advancing login_count."""
    clean_name = username.strip()
    now = _utc_now()
    row = conn.execute("SELECT * FROM users WHERE username = ?", (clean_name,)).fetchone()

    if row is None:
        color = _pick_avatar_color(clean_name)
        cur = conn.execute(
            """
            INSERT INTO users (username, avatar_color, login_count, last_login_at, created_at)
            VALUES (?, ?, 1, ?, ?)
            """,
            (clean_name, color, now, now),
        )
        user_id = cur.lastrowid
        is_new = True
    else:
        user_id = row["id"]
        conn.execute(
            """
            UPDATE users
            SET login_count = login_count + 1, last_login_at = ?
            WHERE id = ?
            """,
            (now, user_id),
        )
        is_new = False

    user_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    user_dict = dict(user_row)
    user_dict["is_new_user"] = is_new
    return user_dict


def get_user_by_id(conn: sqlite3.Connection, user_id: int) -> dict[str, Any] | None:
    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


def list_demo_users(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        "SELECT id, username, avatar_color, login_count FROM users ORDER BY id ASC LIMIT 6"
    ).fetchall()
    return [dict(r) for r in rows]


def _serialize_recipe_summary(row: sqlite3.Row, unseen_ids: set[int]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "country_cuisine": row["country_cuisine"],
        "region_cuisine": row["region_cuisine"],
        "cooking_method": row["cooking_method"],
        "cook_time_minutes": row["cook_time_minutes"],
        "servings": row["servings"],
        "emoji": row["emoji"],
        "summary": row["summary"],
        "author_id": row["author_id"],
        "author_name": row["author_name"],
        "author_color": row["author_color"],
        "created_at": row["created_at"],
        "avg_difficulty": round(row["avg_difficulty"], 1) if row["avg_difficulty"] else 0.0,
        "avg_taste": round(row["avg_taste"], 1) if row["avg_taste"] else 0.0,
        "rating_count": row["rating_count"],
        "is_fresh": row["id"] in unseen_ids,
    }


def query_recipes(
    conn: sqlite3.Connection,
    *,
    user_id: int | None = None,
    country: str | None = None,
    region: str | None = None,
    method: str | None = None,
    search: str | None = None,
    author_id: int | None = None,
    seed: int | None = None,
    mark_seen_count: int = 0,
) -> dict[str, Any]:
    """Fetch filtered recipes with freshness prioritization per login/refresh."""
    clauses: list[str] = []
    params: list[Any] = []

    if country and country != "全部":
        clauses.append("r.country_cuisine = ?")
        params.append(country)
    if region and region != "全部":
        clauses.append("r.region_cuisine = ?")
        params.append(region)
    if method and method != "全部":
        clauses.append("r.cooking_method = ?")
        params.append(method)
    if author_id is not None:
        clauses.append("r.author_id = ?")
        params.append(author_id)
    if search:
        like = f"%{search.strip()}%"
        clauses.append(
            "(r.title LIKE ? OR r.summary LIKE ? OR r.region_cuisine LIKE ? "
            "OR EXISTS (SELECT 1 FROM recipe_ingredients ri WHERE ri.recipe_id = r.id AND ri.name LIKE ?))"
        )
        params.extend([like, like, like, like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    rows = conn.execute(
        f"""
        SELECT
            r.*,
            u.username AS author_name,
            u.avatar_color AS author_color,
            AVG(rt.difficulty_score) AS avg_difficulty,
            AVG(rt.taste_score) AS avg_taste,
            COUNT(rt.id) AS rating_count
        FROM recipes r
        JOIN users u ON u.id = r.author_id
        LEFT JOIN ratings rt ON rt.recipe_id = r.id
        {where_sql}
        GROUP BY r.id
        ORDER BY r.id DESC
        """,
        params,
    ).fetchall()

    all_ids = [r["id"] for r in rows]
    seen_ids: set[int] = set()
    if user_id is not None:
        seen_rows = conn.execute(
            "SELECT recipe_id FROM user_seen_recipes WHERE user_id = ?",
            (user_id,),
        ).fetchall()
        seen_ids = {r["recipe_id"] for r in seen_rows}

    unseen_ids = set(all_ids) - seen_ids

    # If user has seen all currently matching recipes and requested a fresh batch, cycle cleanly.
    if user_id is not None and all_ids and not unseen_ids and mark_seen_count > 0:
        conn.execute(
            "DELETE FROM user_seen_recipes WHERE user_id = ?",
            (user_id,),
        )
        seen_ids = set()
        unseen_ids = set(all_ids)

    unseen_rows = [r for r in rows if r["id"] in unseen_ids]
    seen_rows_list = [r for r in rows if r["id"] in seen_ids]

    rng = random.Random(seed)
    rng.shuffle(unseen_rows)
    rng.shuffle(seen_rows_list)
    ordered_rows = unseen_rows + seen_rows_list

    if user_id is not None and mark_seen_count > 0 and ordered_rows:
        now = _utc_now()
        to_mark = [r["id"] for r in ordered_rows[:mark_seen_count]]
        conn.executemany(
            """
            INSERT OR IGNORE INTO user_seen_recipes (user_id, recipe_id, seen_at)
            VALUES (?, ?, ?)
            """,
            [(user_id, rid, now) for rid in to_mark],
        )

    recipes = [_serialize_recipe_summary(r, unseen_ids) for r in ordered_rows]
    return {
        "recipes": recipes,
        "fresh_count": len(unseen_ids),
        "total_count": len(recipes),
    }


def get_recipe_detail(
    conn: sqlite3.Connection,
    recipe_id: int,
    current_user_id: int | None = None,
) -> dict[str, Any] | None:
    """Return full recipe details including ingredients, steps, and ratings."""
    row = conn.execute(
        """
        SELECT
            r.*,
            u.username AS author_name,
            u.avatar_color AS author_color,
            AVG(rt.difficulty_score) AS avg_difficulty,
            AVG(rt.taste_score) AS avg_taste,
            COUNT(rt.id) AS rating_count
        FROM recipes r
        JOIN users u ON u.id = r.author_id
        LEFT JOIN ratings rt ON rt.recipe_id = r.id
        WHERE r.id = ?
        GROUP BY r.id
        """,
        (recipe_id,),
    ).fetchone()

    if row is None:
        return None

    ingredients = [
        dict(r)
        for r in conn.execute(
            """
            SELECT name, amount, amount_text, unit
            FROM recipe_ingredients
            WHERE recipe_id = ?
            ORDER BY sort_order ASC
            """,
            (recipe_id,),
        ).fetchall()
    ]

    steps = [
        dict(r)
        for r in conn.execute(
            """
            SELECT step_number, instruction, duration_minutes
            FROM recipe_steps
            WHERE recipe_id = ?
            ORDER BY step_number ASC
            """,
            (recipe_id,),
        ).fetchall()
    ]

    ratings = [
        dict(r)
        for r in conn.execute(
            """
            SELECT
                rt.id, rt.user_id, rt.difficulty_score, rt.taste_score,
                rt.comment, rt.updated_at,
                u.username, u.avatar_color
            FROM ratings rt
            JOIN users u ON u.id = rt.user_id
            WHERE rt.recipe_id = ?
            ORDER BY rt.updated_at DESC, rt.id DESC
            """,
            (recipe_id,),
        ).fetchall()
    ]

    my_rating = None
    if current_user_id is not None:
        my_rating = next((r for r in ratings if r["user_id"] == current_user_id), None)

    return {
        "id": row["id"],
        "title": row["title"],
        "country_cuisine": row["country_cuisine"],
        "region_cuisine": row["region_cuisine"],
        "cooking_method": row["cooking_method"],
        "cook_time_minutes": row["cook_time_minutes"],
        "servings": row["servings"],
        "emoji": row["emoji"],
        "summary": row["summary"],
        "author_id": row["author_id"],
        "author_name": row["author_name"],
        "author_color": row["author_color"],
        "created_at": row["created_at"],
        "avg_difficulty": round(row["avg_difficulty"], 1) if row["avg_difficulty"] else 0.0,
        "avg_taste": round(row["avg_taste"], 1) if row["avg_taste"] else 0.0,
        "rating_count": row["rating_count"],
        "ingredients": ingredients,
        "steps": steps,
        "ratings": ratings,
        "my_rating": my_rating,
    }


def create_recipe(
    conn: sqlite3.Connection,
    *,
    author_id: int,
    title: str,
    country_cuisine: str,
    region_cuisine: str,
    cooking_method: str,
    cook_time_minutes: int,
    servings: int,
    emoji: str,
    summary: str,
    ingredients: list[dict[str, Any]],
    steps: list[dict[str, Any]],
) -> int:
    """Insert a new user-published recipe with ingredients and steps."""
    now = _utc_now()
    cur = conn.execute(
        """
        INSERT INTO recipes (
            title, country_cuisine, region_cuisine, cooking_method,
            cook_time_minutes, servings, emoji, summary, author_id, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            title.strip(),
            country_cuisine.strip(),
            region_cuisine.strip(),
            cooking_method.strip(),
            int(cook_time_minutes),
            int(servings),
            (emoji or "🍽️").strip(),
            summary.strip(),
            author_id,
            now,
        ),
    )
    recipe_id = cur.lastrowid

    for idx, ing in enumerate(ingredients, start=1):
        num_val, text_val = _format_amount(ing.get("amount", ""))
        conn.execute(
            """
            INSERT INTO recipe_ingredients (recipe_id, name, amount, amount_text, unit, sort_order)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                recipe_id,
                str(ing["name"]).strip(),
                num_val,
                text_val,
                str(ing.get("unit", "")).strip(),
                idx,
            ),
        )

    for idx, step in enumerate(steps, start=1):
        conn.execute(
            """
            INSERT INTO recipe_steps (recipe_id, step_number, instruction, duration_minutes)
            VALUES (?, ?, ?, ?)
            """,
            (
                recipe_id,
                idx,
                str(step["instruction"]).strip(),
                int(step.get("duration_minutes") or 0),
            ),
        )

    # Mark as seen for the author so their feed prioritizes other people's fresh recipes.
    conn.execute(
        """
        INSERT OR IGNORE INTO user_seen_recipes (user_id, recipe_id, seen_at)
        VALUES (?, ?, ?)
        """,
        (author_id, recipe_id, now),
    )
    return recipe_id


def upsert_rating(
    conn: sqlite3.Connection,
    *,
    recipe_id: int,
    user_id: int,
    difficulty_score: int,
    taste_score: int,
    comment: str = "",
) -> None:
    """Create or update a user's difficulty & taste rating for a recipe."""
    now = _utc_now()
    conn.execute(
        """
        INSERT INTO ratings (recipe_id, user_id, difficulty_score, taste_score, comment, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(recipe_id, user_id) DO UPDATE SET
            difficulty_score = excluded.difficulty_score,
            taste_score = excluded.taste_score,
            comment = excluded.comment,
            updated_at = excluded.updated_at
        """,
        (recipe_id, user_id, int(difficulty_score), int(taste_score), comment.strip(), now),
    )


def get_metadata(conn: sqlite3.Connection) -> dict[str, Any]:
    """Return cuisine taxonomy, cooking methods, and dynamic regions."""
    dynamic_regions: dict[str, list[str]] = {
        k: list(v) for k, v in CUISINE_TAXONOMY.items()
    }
    rows = conn.execute(
        "SELECT DISTINCT country_cuisine, region_cuisine FROM recipes ORDER BY country_cuisine, region_cuisine"
    ).fetchall()
    for row in rows:
        country = row["country_cuisine"]
        region = row["region_cuisine"]
        bucket = dynamic_regions.setdefault(country, [])
        if region not in bucket:
            bucket.append(region)

    return {
        "cuisines": dynamic_regions,
        "cooking_methods": COOKING_METHODS,
        "demo_users": list_demo_users(conn),
    }
