"""User-submitted Nominatim searches; one process, global pacing, persistent cache."""

import hashlib
import json
import math
import sqlite3
import threading
import time

import httpx

from .config import DATA_DIR, NOMINATIM_URL, NOMINATIM_REVERSE_URL, USER_AGENT
from .cities import city_config, coverage_geometry, contains


class Geocoder:
    def __init__(self, cache_path=None, url=NOMINATIM_URL, client=None, reverse_url=NOMINATIM_REVERSE_URL):
        self.cache_path = cache_path or DATA_DIR / "geocoding.sqlite3"
        self.url = url
        self.reverse_url = reverse_url
        self.client = client or httpx.Client(timeout=15, headers={"User-Agent": USER_AGENT})
        self.lock = threading.Lock()
        self.last_request = 0.0

    def search(self, query, city_id="athens", manifest=None):
        city = city_config(city_id)
        coverage = coverage_geometry(city_id, manifest)
        if coverage is None:
            raise ValueError("The selected city coverage is not available.")
        bbox = coverage.bounds
        query = " ".join(query.split())
        if not 3 <= len(query) <= 120:
            raise ValueError("Enter between 3 and 120 characters to search.")
        west, south, east, north = bbox
        params = {"q": query, "format": "jsonv2", "limit": 5,
                  "viewbox": f"{west},{north},{east},{south}", "bounded": 1,
                  "countrycodes": city["country"], "accept-language": city["languages"]}
        def parse(items):
            results = []
            for item in items:
                lat, lon = float(item["lat"]), float(item["lon"])
                if contains(coverage, lat, lon):
                    results.append({"name": item.get("name") or item["display_name"].split(",")[0],
                                    "label": item["display_name"], "coordinates": [lon, lat]})
            return results
        return self._cached([query.casefold(), city_id, coverage.wkb_hex, city["country"], city["languages"], self.url],
                            self.url, params, parse)

    def reverse(self, lat, lon, city_id="athens", manifest=None):
        city = city_config(city_id)
        coverage = coverage_geometry(city_id, manifest)
        if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
            raise ValueError("Coordinates must be valid latitude and longitude in degrees.")
        if coverage is None or not contains(coverage, lat, lon):
            raise ValueError("Choose a point inside the selected city coverage.")
        def parse(item):
            if item is None or item.get("error"):
                return None
            label = item["display_name"].strip()
            if not label:
                return None
            return {"name": item.get("name") or label.split(",")[0], "label": label, "coordinates": [lon, lat]}
        return self._cached(["reverse", lat, lon, city_id, coverage.wkb_hex, city["languages"], self.reverse_url],
                            self.reverse_url, {"lat": lat, "lon": lon, "format": "jsonv2",
                                               "addressdetails": 1, "accept-language": city["languages"]},
                            parse, missing_ok=True)

    def _cached(self, key_parts, url, params, parse, missing_ok=False):
        key = hashlib.sha256(json.dumps(key_parts).encode()).hexdigest()
        with self.lock:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            with sqlite3.connect(self.cache_path) as cache:
                cache.execute("CREATE TABLE IF NOT EXISTS searches (key TEXT PRIMARY KEY, result TEXT NOT NULL)")
                hit = cache.execute("SELECT result FROM searches WHERE key = ?", (key,)).fetchone()
                if hit:
                    return json.loads(hit[0])
                time.sleep(max(0, 1.05 - (time.monotonic() - self.last_request)))
                self.last_request = time.monotonic()
                response = self.client.get(url, params=params)
                if missing_ok and response.status_code == 404:
                    results = parse(None)
                else:
                    response.raise_for_status()
                    results = parse(response.json())
                cache.execute("INSERT OR REPLACE INTO searches VALUES (?, ?)", (key, json.dumps(results)))
                return results

    def close(self):
        self.client.close()
