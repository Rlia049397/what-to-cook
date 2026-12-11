"""Flask backend for 「今天吃什么 · 青年灶台」."""

from __future__ import annotations

import os
import random
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory, session

from db import (
    create_recipe,
    get_connection,
    get_metadata,
    get_recipe_detail,
    get_user_by_id,
    init_db,
    login_or_register_user,
    query_recipes,
    upsert_rating,
)
from seed_recipes import COOKING_METHODS

STATIC_DIR = Path(__file__).resolve().parent / "static"


def create_app(db_path: Path | None = None) -> Flask:
    """Create and configure the Flask application."""
    app = Flask(__name__, static_folder=str(STATIC_DIR), static_url_path="/static")
    app.secret_key = os.environ.get("WHAT_TO_COOK_SECRET", "what-to-cook-local-dev-key")
    app.config["DB_PATH"] = db_path

    init_db(db_path)

    def _current_user_id() -> int | None:
        uid = session.get("user_id")
        return int(uid) if uid is not None else None

    def _ensure_feed_seed() -> int:
        seed = session.get("feed_seed")
        if seed is None:
            seed = random.SystemRandom().randint(1, 10_000_000)
            session["feed_seed"] = seed
        return int(seed)

    @app.get("/")
    def index():
        return send_from_directory(STATIC_DIR, "index.html")

    @app.get("/api/bootstrap")
    def bootstrap():
        seed = _ensure_feed_seed()
        uid = _current_user_id()
        with get_connection(app.config["DB_PATH"]) as conn:
            user = get_user_by_id(conn, uid) if uid is not None else None
            if uid is not None and user is None:
                session.pop("user_id", None)
                uid = None
            metadata = get_metadata(conn)
            feed = query_recipes(conn, user_id=uid, seed=seed)
        return jsonify({"user": user, "metadata": metadata, "feed": feed})

    @app.post("/api/login")
    def login():
        payload = request.get_json(silent=True) or {}
        username = str(payload.get("username", "")).strip()
        if not username or len(username) > 20:
            return jsonify({"error": "请输入1到20个字的昵称"}), 400

        new_seed = random.SystemRandom().randint(1, 10_000_000)
        with get_connection(app.config["DB_PATH"]) as conn:
            user = login_or_register_user(conn, username)
            session["user_id"] = user["id"]
            session["feed_seed"] = new_seed
            metadata = get_metadata(conn)
            feed = query_recipes(
                conn,
                user_id=user["id"],
                seed=new_seed,
                mark_seen_count=6,
            )
        return jsonify({"user": user, "metadata": metadata, "feed": feed})

    @app.post("/api/logout")
    def logout():
        session.pop("user_id", None)
        session["feed_seed"] = random.SystemRandom().randint(1, 10_000_000)
        return jsonify({"ok": True})

    @app.get("/api/recipes")
    def list_recipes():
        uid = _current_user_id()
        seed = _ensure_feed_seed()
        country = request.args.get("country")
        region = request.args.get("region")
        method = request.args.get("method")
        search = request.args.get("search")
        mine = request.args.get("mine") == "1"

        if mine and uid is None:
            return jsonify({"recipes": [], "fresh_count": 0, "total_count": 0})

        with get_connection(app.config["DB_PATH"]) as conn:
            feed = query_recipes(
                conn,
                user_id=uid,
                country=country,
                region=region,
                method=method,
                search=search,
                author_id=uid if mine else None,
                seed=seed,
            )
        return jsonify(feed)

    @app.post("/api/recipes/refresh")
    def refresh_recipes():
        payload = request.get_json(silent=True) or {}
        uid = _current_user_id()
        new_seed = random.SystemRandom().randint(1, 10_000_000)
        session["feed_seed"] = new_seed

        with get_connection(app.config["DB_PATH"]) as conn:
            feed = query_recipes(
                conn,
                user_id=uid,
                country=payload.get("country"),
                region=payload.get("region"),
                method=payload.get("method"),
                search=payload.get("search"),
                seed=new_seed,
                mark_seen_count=6,
            )
        return jsonify(feed)

    @app.get("/api/recipes/random")
    def random_recipe():
        uid = _current_user_id()
        country = request.args.get("country")
        region = request.args.get("region")
        method = request.args.get("method")
        seed = random.SystemRandom().randint(1, 10_000_000)

        with get_connection(app.config["DB_PATH"]) as conn:
            feed = query_recipes(
                conn,
                user_id=uid,
                country=country,
                region=region,
                method=method,
                seed=seed,
            )
            candidates = feed["recipes"]
            if not candidates:
                return jsonify({"error": "当前筛选条件下暂无菜谱，试试放宽条件吧"}), 404
            fresh_candidates = [c for c in candidates if c["is_fresh"]]
            pool = fresh_candidates or candidates
            picked = random.SystemRandom().choice(pool[: min(len(pool), 6)])
            detail = get_recipe_detail(conn, picked["id"], current_user_id=uid)
        return jsonify({"recipe": detail})

    @app.get("/api/recipes/<int:recipe_id>")
    def recipe_detail(recipe_id: int):
        uid = _current_user_id()
        with get_connection(app.config["DB_PATH"]) as conn:
            detail = get_recipe_detail(conn, recipe_id, current_user_id=uid)
        if detail is None:
            return jsonify({"error": "找不到这道菜谱"}), 404
        return jsonify({"recipe": detail})

    @app.post("/api/recipes")
    def publish_recipe():
        uid = _current_user_id()
        if uid is None:
            return jsonify({"error": "请先登录后再发布菜谱"}), 401

        payload = request.get_json(silent=True) or {}
        title = str(payload.get("title", "")).strip()
        country = str(payload.get("country_cuisine", "")).strip()
        region = str(payload.get("region_cuisine", "")).strip()
        method = str(payload.get("cooking_method", "")).strip()
        summary = str(payload.get("summary", "")).strip()
        emoji = str(payload.get("emoji", "🍽️")).strip()

        try:
            cook_time = int(payload.get("cook_time_minutes", 0))
            servings = int(payload.get("servings", 1))
        except (TypeError, ValueError):
            return jsonify({"error": "烹饪时间和份数必须为整数"}), 400

        ingredients = [
            ing
            for ing in (payload.get("ingredients") or [])
            if str(ing.get("name", "")).strip()
        ]
        steps = [
            st
            for st in (payload.get("steps") or [])
            if str(st.get("instruction", "")).strip()
        ]

        if not title:
            return jsonify({"error": "请填写菜谱名称"}), 400
        if not country or not region:
            return jsonify({"error": "请选择国家菜系和细分地区菜系"}), 400
        if method not in COOKING_METHODS:
            return jsonify({"error": "烹饪方式仅支持微波炉、烤箱或平底锅"}), 400
        if cook_time < 1 or cook_time > 300:
            return jsonify({"error": "烹饪时间请在 1 到 300 分钟之间"}), 400
        if servings < 1 or servings > 10:
            return jsonify({"error": "默认份数请在 1 到 10 之间"}), 400
        if not ingredients:
            return jsonify({"error": "请至少添加一项食材及用量"}), 400
        if not steps:
            return jsonify({"error": "请至少添加一个烹饪步骤"}), 400

        with get_connection(app.config["DB_PATH"]) as conn:
            recipe_id = create_recipe(
                conn,
                author_id=uid,
                title=title,
                country_cuisine=country,
                region_cuisine=region,
                cooking_method=method,
                cook_time_minutes=cook_time,
                servings=servings,
                emoji=emoji,
                summary=summary,
                ingredients=ingredients,
                steps=steps,
            )
            detail = get_recipe_detail(conn, recipe_id, current_user_id=uid)
            metadata = get_metadata(conn)
        return jsonify({"recipe": detail, "metadata": metadata}), 201

    @app.post("/api/recipes/<int:recipe_id>/rate")
    def rate_recipe(recipe_id: int):
        uid = _current_user_id()
        if uid is None:
            return jsonify({"error": "请先登录后再进行评分"}), 401

        payload = request.get_json(silent=True) or {}
        try:
            difficulty = int(payload.get("difficulty_score", 0))
            taste = int(payload.get("taste_score", 0))
        except (TypeError, ValueError):
            return jsonify({"error": "评分必须是 1 到 5 的整数"}), 400

        if not (1 <= difficulty <= 5) or not (1 <= taste <= 5):
            return jsonify({"error": "烹饪难度与味道评分需在 1 到 5 星之间"}), 400

        comment = str(payload.get("comment", "")).strip()
        if len(comment) > 200:
            return jsonify({"error": "评价内容请控制在 200 字以内"}), 400

        with get_connection(app.config["DB_PATH"]) as conn:
            existing = get_recipe_detail(conn, recipe_id)
            if existing is None:
                return jsonify({"error": "找不到这道菜谱"}), 404
            upsert_rating(
                conn,
                recipe_id=recipe_id,
                user_id=uid,
                difficulty_score=difficulty,
                taste_score=taste,
                comment=comment,
            )
            detail = get_recipe_detail(conn, recipe_id, current_user_id=uid)
        return jsonify({"recipe": detail})

    return app


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5055"))
    application = create_app()
    application.run(host="127.0.0.1", port=port, debug=False)
