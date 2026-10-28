"""User-submitted Nominatim searches; one process, global pacing, persistent cache."""

import hashlib
import json
import sqlite3
import threading
import time

import httpx

from .config import BBOX, DATA_DIR, NOMINATIM_URL, USER_AGENT, inside_bbox


class Geocoder:
    def __init__(self, cache_path=None, url=NOMINATIM_URL, client=None):
        self.cache_path = cache_path or DATA_DIR / "geocoding.sqlite3"
        self.url = url
        self.client = client or httpx.Client(timeout=15, headers={"User-Agent": USER_AGENT})
        self.lock = threading.Lock()
        self.last_request = 0.0

    def search(self, query):
        query = " ".join(query.split())
        if not 3 <= len(query) <= 120:
            raise ValueError("Enter between 3 and 120 characters to search.")
        key = hashlib.sha256(json.dumps([query.casefold(), BBOX, self.url]).encode()).hexdigest()
        with self.lock:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            with sqlite3.connect(self.cache_path) as cache:
                cache.execute("CREATE TABLE IF NOT EXISTS searches (key TEXT PRIMARY KEY, result TEXT NOT NULL)")
                hit = cache.execute("SELECT result FROM searches WHERE key = ?", (key,)).fetchone()
                if hit:
                    return json.loads(hit[0])
                time.sleep(max(0, 1.05 - (time.monotonic() - self.last_request)))
                self.last_request = time.monotonic()
                west, south, east, north = BBOX
                response = self.client.get(self.url, params={"q": query, "format": "jsonv2", "limit": 5,
                    "viewbox": f"{west},{north},{east},{south}", "bounded": 1, "countrycodes": "gr", "accept-language": "en,el"})
                response.raise_for_status()
                results = []
                for item in response.json():
                    lat, lon = float(item["lat"]), float(item["lon"])
                    if inside_bbox(lat, lon):
                        results.append({"name": item.get("name") or item["display_name"].split(",")[0],
                                        "label": item["display_name"], "coordinates": [lon, lat]})
                cache.execute("INSERT OR REPLACE INTO searches VALUES (?, ?)", (key, json.dumps(results)))
                return results

    def close(self):
        self.client.close()
