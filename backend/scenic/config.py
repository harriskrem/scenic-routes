"""Small, environment-configurable application settings."""

import hashlib
import json
import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT = BACKEND_DIR.parent
CLOUD_RUNTIME = os.getenv("VERCEL") == "1" and os.getenv("VERCEL_ENV") != "development"
DATA_DIR = Path(os.getenv("SCENIC_DATA_DIR", str(BACKEND_DIR / ("deployment-data" if CLOUD_RUNTIME else "data"))))
BBOX = tuple(float(v) for v in os.getenv("SCENIC_BBOX", "23.68,37.94,23.78,38.01").split(","))
if len(BBOX) != 4 or not (-180 <= BBOX[0] < BBOX[2] <= 180 and -90 <= BBOX[1] < BBOX[3] <= 90):
    raise ValueError("SCENIC_BBOX must be west,south,east,north in degrees")
CRS = "EPSG:32634"
WALK_METRES_PER_MINUTE = 80  # 4.8 km/h; excludes stops and slope.
MAX_SNAP_METRES = 200
USER_AGENT = "ScenicRoutes/0.2 (local walking-route planner)"
NOMINATIM_URL = os.getenv("SCENIC_NOMINATIM_URL", "https://nominatim.openstreetmap.org/search")
NOMINATIM_REVERSE_URL = os.getenv("SCENIC_NOMINATIM_REVERSE_URL", NOMINATIM_URL.rsplit('/', 1)[0] + '/reverse')
RAW_KEY = hashlib.sha256(json.dumps(BBOX).encode()).hexdigest()[:12]


def inside_bbox(lat: float, lon: float) -> bool:
    return BBOX[0] <= lon <= BBOX[2] and BBOX[1] <= lat <= BBOX[3]
