"""End-to-end API tests for 「今天吃什么 · 青年灶台」."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR))

from app import create_app


class WhatToCookApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp_dir.name) / "test.db"
        self.app = create_app(db_path=self.db_path)
        self.client = self.app.test_client()

    def tearDown(self) -> None:
        self.tmp_dir.cleanup()

    def test_bootstrap_and_filters(self) -> None:
        res = self.client.get("/api/bootstrap")
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertGreaterEqual(data["feed"]["total_count"], 20)
        self.assertIn("中餐", data["metadata"]["cuisines"])
        self.assertIn("法餐", data["metadata"]["cuisines"])
        self.assertIn("日韩餐", data["metadata"]["cuisines"])
        self.assertEqual(set(data["metadata"]["cooking_methods"]), {"平底锅", "微波炉", "烤箱"})

        # Filter by country & region & method
        sichuan = self.client.get("/api/recipes?country=中餐&region=川菜").get_json()
        self.assertGreaterEqual(sichuan["total_count"], 2)
        self.assertTrue(all(r["region_cuisine"] == "川菜" for r in sichuan["recipes"]))

        microwave = self.client.get("/api/recipes?method=微波炉").get_json()
        self.assertGreaterEqual(microwave["total_count"], 4)
        self.assertTrue(all(r["cooking_method"] == "微波炉" for r in microwave["recipes"]))

    def test_login_surfaces_fresh_recipes_each_time(self) -> None:
        first_login = self.client.post("/api/login", json={"username": "测试青年"}).get_json()
        self.assertEqual(first_login["user"]["login_count"], 1)
        first_top_six = {r["id"] for r in first_login["feed"]["recipes"][:6]}
        total = first_login["feed"]["total_count"]
        self.assertGreater(total, 12)

        # Second login should surface unseen recipes at the front
        second_login = self.client.post("/api/login", json={"username": "测试青年"}).get_json()
        self.assertEqual(second_login["user"]["login_count"], 2)
        second_top_six = {r["id"] for r in second_login["feed"]["recipes"][:6]}
        self.assertTrue(first_top_six.isdisjoint(second_top_six))

    def test_publish_and_mutual_rating_flow(self) -> None:
        # Unauthenticated publish fails
        unauth = self.client.post("/api/recipes", json={"title": "番茄炒蛋"})
        self.assertEqual(unauth.status_code, 401)

        # User A logs in and publishes a recipe
        self.client.post("/api/login", json={"username": "小厨A"})
        create_res = self.client.post(
            "/api/recipes",
            json={
                "title": "微波炉香葱鸡蛋拌面",
                "country_cuisine": "中餐",
                "region_cuisine": "家常菜",
                "cooking_method": "微波炉",
                "cook_time_minutes": 9,
                "servings": 1,
                "emoji": "🍜",
                "summary": "宿舍党9分钟夜宵救星",
                "ingredients": [
                    {"name": "鲜面条", "amount": "120", "unit": "g"},
                    {"name": "鸡蛋", "amount": "1", "unit": "个"},
                ],
                "steps": [
                    {"instruction": "碗中加水高火叮4分钟煮熟面条。", "duration_minutes": 4},
                    {"instruction": "拌入葱油和煎蛋即可。", "duration_minutes": 5},
                ],
            },
        )
        self.assertEqual(create_res.status_code, 201)
        recipe = create_res.get_json()["recipe"]
        recipe_id = recipe["id"]
        self.assertEqual(recipe["author_name"], "小厨A")
        self.assertEqual(len(recipe["ingredients"]), 2)
        self.assertEqual(len(recipe["steps"]), 2)

        # User B logs in and rates difficulty & taste
        self.client.post("/api/login", json={"username": "试吃官B"})
        rate_res = self.client.post(
            f"/api/recipes/{recipe_id}/rate",
            json={"difficulty_score": 1, "taste_score": 5, "comment": "太简单了，味道绝！"},
        )
        self.assertEqual(rate_res.status_code, 200)
        rated = rate_res.get_json()["recipe"]
        self.assertEqual(rated["rating_count"], 1)
        self.assertEqual(rated["avg_difficulty"], 1.0)
        self.assertEqual(rated["avg_taste"], 5.0)
        self.assertEqual(rated["ratings"][0]["comment"], "太简单了，味道绝！")

        # User B updates their rating
        update_res = self.client.post(
            f"/api/recipes/{recipe_id}/rate",
            json={"difficulty_score": 2, "taste_score": 4, "comment": "多加点生抽更好吃"},
        )
        self.assertEqual(update_res.status_code, 200)
        updated = update_res.get_json()["recipe"]
        self.assertEqual(updated["rating_count"], 1)
        self.assertEqual(updated["avg_difficulty"], 2.0)
        self.assertEqual(updated["avg_taste"], 4.0)

    def test_random_blindbox_endpoint(self) -> None:
        res = self.client.get("/api/recipes/random?method=烤箱")
        self.assertEqual(res.status_code, 200)
        recipe = res.get_json()["recipe"]
        self.assertEqual(recipe["cooking_method"], "烤箱")
        self.assertTrue(len(recipe["ingredients"]) > 0)
        self.assertTrue(len(recipe["steps"]) > 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
